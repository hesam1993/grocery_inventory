import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import { navigationMetrics, prefetchMetrics, routeName, routes, summarizeRows } from './metrics.mjs'
import { install } from './observe-route.mjs'

// Delay only anchor visibility. Keep real links, navigation, HTTP caches and network intact.
function gateLinks() {
  const anchors = new Map()
  window.IntersectionObserver = class extends IntersectionObserver {
    observe(element) {
      if (element instanceof HTMLAnchorElement) anchors.set(element, this)
      else super.observe(element)
    }
    unobserve(element) {
      anchors.delete(element)
      super.unobserve(element)
    }
    reveal(element) {
      super.observe(element)
    }
  }
  window.reveal = () => {
    for (const [link, observer] of anchors) observer.reveal(link)
    anchors.clear()
  }
}

async function profile(browser, enabled, start, circuit) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, hasTouch: true })
  await setup(page)
  await page.addInitScript(install)
  await page.addInitScript(gateLinks)
  const completed = new Set()
  const placeholders = new Set()
  let transfers = []
  const pending = new Set()
  let last = 0
  let invalid = false
  page.on('request', (req) => {
    if (['document', 'fetch', 'xhr'].includes(req.resourceType())) pending.add(req)
  })
  page.on('requestfailed', (req) => {
    if (pending.delete(req)) invalid = true
  })
  page.on('requestfinished', async (req) => {
    if (!pending.has(req)) return
    try {
      const response = await req.response()
      assert(response?.ok() && req.method() === 'GET')
      const prefetch = !!req.headers()['next-router-prefetch']
      const path = routeName(req.url())
      const { responseBodySize: bytes } = await req.sizes()
      if (prefetch) {
        const body = await response.text()
        assert.doesNotMatch(body, /Benchmark|Profiler|Alpha|Seed [0-9]/)
        for (const [label] of body.matchAll(
          /Loading (your dashboard|inventory|shopping list|activity)/g,
        ))
          placeholders.add(label)
        completed.add(path)
      }
      transfers.push({ prefetch, bytes, path })
    } catch {
      invalid = true
    } finally {
      pending.delete(req)
      last = Date.now()
    }
  })
  async function measure(action, background = false) {
    transfers = []
    writeFileSync(file, '')
    await action()
    const ready = (last = Date.now())
    while (pending.size || Date.now() - last < 300) {
      if (Date.now() - ready > 10000) throw Error('traffic did not settle')
      await page.waitForTimeout(25)
    }
    assert(!invalid, 'unexpected response or private prefetch')
    const spans = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    const traffic = prefetchMetrics(transfers, background ? spans : [])
    if (!enabled) assert.equal(traffic.shellRequests, 0)
    if (background) {
      assert(transfers.every((t) => t.prefetch))
      console.log(
        JSON.stringify({
          phase: action.name,
          start,
          enabled,
          placeholders: [...placeholders],
          ...traffic,
          paths: transfers.map((t) => t.path),
          proxy: navigationMetrics(spans).proxyClaimsCalls ?? 0,
        }),
      )
    }
    return { traffic, server: navigationMetrics(spans) }
  }
  await measure(async () => {
    await page.goto(app + start)
    assert(await page.evaluate(() => window.sample))
  })
  const link = (path) => page.locator('header a[href="' + path + '"]:visible')
  await measure(async function viewport() {
    if (enabled) await page.evaluate(() => window.reveal())
  }, true)
  for (const path of circuit)
    if (path !== start)
      assert.equal(completed.has(path), enabled, 'expected prefetch cohort for ' + path)
  if (start === '/') {
    await measure(async function focus() {
      await link('/').focus()
      await page.keyboard.press('Tab')
      assert(await link('/inventory').evaluate((el) => document.activeElement === el))
    }, true)
    await measure(async function hover() {
      await link('/inventory').hover()
    }, true)
    await measure(async function touch() {
      const cdp = await page.context().newCDPSession(page)
      const { x, y, width, height } = await link('/inventory').boundingBox()
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
      })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await cdp.detach()
    }, true)
  }
  // Only release the initial links. Additional pages cannot warm the control group.
  const rows = new Map(circuit.map((path) => [path, []]))
  for (let i = 0; i <= warm; i++)
    for (const path of circuit) {
      const prior = Number(completed.has(path))
      let sample
      const { traffic, server } = await measure(async () => {
        await link(path).click()
        sample = await page.evaluate(() => window.sample)
        assert(sample)
      })
      const requests = transfers.filter((t) => !t.prefetch && t.path === path).length
      assert.equal(traffic.shellRequests, 0, 'unexpected prefetch during navigation')
      assert.equal(requests, 1)
      assert.equal(server.membersCalls, 1)
      assert.equal(server.household_session_is_validCalls, 1)
      rows
        .get(path)
        .push({
          prior,
          usable: sample.usable,
          fallback: sample.fallback,
          feedback: sample.feedback,
          requests,
          navigationBytes: traffic.navigationBytes,
        })
    }
  for (const [path, samples] of rows)
    console.log(JSON.stringify({ start, enabled, path, metrics: summarizeRows(samples) }))
  await page.context().close()
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  console.log(JSON.stringify({ browser: browser.version(), size, warm }))
  for (const enabled of [true, false]) {
    await profile(browser, enabled, '/', routes)
    // Dashboard is already visited in the first circuit. Start elsewhere for a cold Dashboard.
    await profile(browser, enabled, '/activity', ['/', '/activity'])
  }
} finally {
  await browser.close()
}

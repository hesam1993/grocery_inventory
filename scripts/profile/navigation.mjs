import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import { navigationMetrics, routeName, routes, summarizeRows } from './metrics.mjs'
import { install } from './observe-route.mjs'

async function profile(page) {
  await setup(page)
  await page.addInitScript(install)
  const prefetched = new Set()
  const pending = new Set()
  let lastActivity = 0
  let traffic = []
  page.on('request', (req) => {
    if (['document', 'fetch', 'xhr'].includes(req.resourceType())) pending.add(req)
  })
  page.on('requestfailed', (req) => {
    if (pending.delete(req)) lastActivity = Date.now()
  })
  page.on('requestfinished', async (req) => {
    if (!pending.has(req)) return
    const path = routeName(req.url())
    const prefetch = !!req.headers()['next-router-prefetch']
    const response = await req.response()
    if (response?.ok()) {
      if (prefetch && routes.includes(path)) prefetched.add(path)
      const { startTime, responseEnd } = req.timing()
      traffic.push([prefetch ? 'prefetch' : path, startTime, startTime + responseEnd])
    }
    pending.delete(req)
    lastActivity = Date.now()
  })
  async function visit(kind, path) {
    traffic = []
    writeFileSync(file, '')
    if (kind === 'direct') prefetched.clear()
    const priorPrefetch = prefetched.has(path)
    if (kind === 'direct') await page.goto(app + path)
    else if (kind === 'link') await page.locator(`header a[href="${path}"]:visible`).click()
    else if (kind === 'reconnect') {
      await page.context().setOffline(true)
      await page.getByText(/You’re offline/).waitFor()
      await page.evaluate(() =>
        window.addEventListener('online', () => window.observeRoute('/'), { once: true }),
      )
      await page.context().setOffline(false)
      await page.waitForFunction(() => navigator.onLine)
    } else
      await page.evaluate(
        ({ kind, path }) => {
          window.observeRoute(path)
          if (kind === 'focus') window.dispatchEvent(new Event('focus'))
          else history[kind]()
        },
        { kind, path },
      )
    const sample = await page.evaluate(() => window.sample)
    if (!sample) throw Error('destination unavailable')
    // A previous document's networkidle state can survive a client transition.
    const ready = Date.now()
    lastActivity = ready
    while (pending.size || Date.now() - lastActivity < 300) {
      if (Date.now() - ready > 10000) throw Error('traffic did not settle')
      await page.waitForTimeout(50)
    }
    const browserSpans = traffic.map(([op, a, b]) => [
      op === path ? 'destination' : routes.includes(op) ? 'other' : op,
      a,
      b,
    ])
    const spans = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    // Include the end of the stream even when the last panel is inside a closed dialog.
    const { started, ...timing } = sample
    for (const [op, , end] of browserSpans) {
      if (op === 'destination') timing.complete = Math.max(timing.complete, end - started)
    }
    const metrics = navigationMetrics([...spans, ...browserSpans])
    if (['focus', 'reconnect'].includes(kind) && !metrics.accessCalls)
      throw Error('missing access check')
    if (kind === 'direct' && !metrics.membersCalls) throw Error('missing membership')
    return {
      ...timing,
      ...metrics,
      priorPrefetch: Number(priorPrefetch),
      noFetchAfterPrefetch: Number(priorPrefetch && !metrics.destinationCalls),
    }
  }
  const rows = new Map(routes.map((path) => [path, []]))
  console.log(JSON.stringify({ kind: 'direct', route: '/', metrics: await visit('direct', '/') }))
  for (let i = 0; i <= warm; i++) {
    for (const path of routes) rows.get(path).push(await visit('link', path))
  }
  for (const [route, samples] of rows) {
    const metrics = summarizeRows(samples)
    const noFetch = samples.filter((row) => row.noFetchAfterPrefetch).length
    console.log(JSON.stringify({ kind: 'link', route, size, warm, noFetch, metrics }))
  }
  for (const [kind, route] of [
    ['back', '/activity'],
    ['forward', '/'],
    ['focus', '/'],
    ['reconnect', '/'],
  ]) {
    console.log(JSON.stringify({ kind, route, metrics: await visit(kind, route) }))
  }
  for (const route of routes.slice(0, 3))
    console.log(JSON.stringify({ kind: 'direct', route, metrics: await visit('direct', route) }))
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const viewport = { width: 1366, height: 900 }
  console.log(JSON.stringify({ browser: browser.version(), viewport, size, warm }))
  await profile(await browser.newPage({ viewport }))
} catch (error) {
  console.error(
    'Profile failed',
    [
      'destination unavailable',
      'traffic did not settle',
      'missing membership',
      'missing access check',
      'fixture',
    ].includes(error.message)
      ? error.message
      : 'browser or server unavailable',
  )
  process.exitCode = 1
} finally {
  await browser.close()
}

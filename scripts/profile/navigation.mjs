import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import { navigationMetrics, summarize } from './metrics.mjs'

const routes = ['/inventory', '/shopping-list', '/activity', '/']

// Runs before the document paints, and again from the capturing click listener.
function install() {
  const controls = {
    '/': '#restock-title',
    '/inventory': 'button[aria-label="Restock Alpha"]:enabled',
    '/shopping-list': 'button[aria-label="Bought Alpha"]:enabled',
    '/activity': 'main ol a[href^="/inventory?stock="]',
  }
  const visible = (el) => el?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  const shown = (selector) => [...document.querySelectorAll(selector)].some(visible)
  window.observeRoute = (path, start = performance.now()) => {
    window.sample = new Promise((resolve) => {
      let feedback,
        since,
        fallback = 0
      function frame() {
        const now = performance.now()
        const elapsed = now - start
        const loading = [...document.querySelectorAll('p')].some(
          (el) =>
            /^(Loading |Checking household access)/.test(el.textContent.trim()) && visible(el),
        )
        if (loading) {
          feedback ??= elapsed
          since ??= now
        } else if (since !== undefined) {
          fallback += now - since
          since = undefined
        }
        if (
          !loading &&
          location.pathname === path &&
          shown(controls[path]) &&
          shown('header a[href="/inventory"]') &&
          shown('header button:enabled')
        ) {
          return resolve({ feedback: feedback ?? elapsed, fallback, usable: elapsed })
        }
        if (elapsed > 10000) return resolve(null)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  }
  window.observeRoute(location.pathname, 0)
  document.addEventListener(
    'click',
    (event) => {
      const link = event.target.closest('header a')
      if (link) window.observeRoute(link.pathname)
    },
    true,
  )
}

async function profile(page) {
  await setup(page)
  await page.addInitScript(install)
  const prefetched = new Set()
  let traffic = []
  page.on('requestfinished', (req) => {
    if (!['document', 'fetch', 'xhr'].includes(req.resourceType())) return
    const path = new URL(req.url()).pathname
    const prefetch = !!req.headers()['next-router-prefetch']
    if (prefetch) prefetched.add(path)
    const { startTime, responseEnd } = req.timing()
    traffic.push([prefetch ? 'prefetch' : path, startTime, startTime + responseEnd])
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
    // Let background link prefetch finish outside the timed UI window.
    await page.waitForTimeout(300)
    await page.waitForLoadState('networkidle')
    const browserSpans = traffic.map(([op, a, b]) => [
      op === 'prefetch' ? op : op === path ? 'destination' : 'other',
      a,
      b,
    ])
    const spans = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    const metrics = navigationMetrics([...spans, ...browserSpans])
    if (['focus', 'reconnect'].includes(kind) && !metrics.otherCalls)
      throw Error('missing access check')
    if (kind === 'direct' && !metrics.membersCalls) throw Error('missing membership')
    return {
      ...sample,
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
    const keys = new Set(samples.flatMap(Object.keys))
    const metrics = Object.fromEntries(
      [...keys].map((key) => [key, summarize(samples.map((s) => s[key] ?? 0))]),
    )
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
    ['destination unavailable', 'missing membership', 'missing access check', 'fixture'].includes(
      error.message,
    )
      ? error.message
      : 'browser or server unavailable',
  )
  process.exitCode = 1
} finally {
  await browser.close()
}

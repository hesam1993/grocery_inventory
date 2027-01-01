import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import {
  checkVerification,
  navigationMetrics,
  routeName,
  routes,
  summarizeRows,
} from './metrics.mjs'
import { install, observeTraffic } from './observe-route.mjs'

async function profile(page) {
  await setup(page)
  await page.addInitScript(install)
  const prefetched = new Set()
  let traffic = []
  const settledSpans = observeTraffic(
    page,
    file,
    async (req) => {
      const path = routeName(req.url())
      const prefetch = !!req.headers()['next-router-prefetch']
      const response = await req.response()
      if (response?.ok()) {
        if (prefetch && routes.includes(path)) prefetched.add(path)
        const { startTime, responseEnd } = req.timing()
        traffic.push([prefetch ? 'prefetch' : path, startTime, startTime + responseEnd])
      }
    },
    { allowFailed: true },
  )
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
    const spans = await settledSpans()
    const browserSpans = traffic.map(([op, a, b]) => [
      op === path ? 'destination' : routes.includes(op) ? 'other' : op,
      a,
      b,
    ])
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
    if (kind === 'focus' || kind === 'reconnect') {
      const samples = []
      for (let i = 0; i <= warm; i++) {
        const sample = await visit(kind, route)
        checkVerification(sample)
        samples.push(sample)
      }
      console.log(JSON.stringify({ kind, route, size, warm, metrics: summarizeRows(samples) }))
    } else console.log(JSON.stringify({ kind, route, metrics: await visit(kind, route) }))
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
      'unexpected verification count',
      'fixture',
    ].includes(error.message)
      ? error.message
      : 'browser or server unavailable',
  )
  process.exitCode = 1
} finally {
  await browser.close()
}

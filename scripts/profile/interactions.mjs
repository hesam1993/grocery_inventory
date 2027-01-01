import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import {
  interactionLimit,
  checkBudget,
  checkInteractionReads,
  operationMetrics,
  summarizeRows,
} from './metrics.mjs'

// Installed before dispatch so even synchronous local updates are sampled.
function observe({ step, selector, event }) {
  const target = document.querySelector(selector)
  const initial = target.value
  window.sample = new Promise((resolve) => {
    document.addEventListener(
      event,
      () => {
        const start = performance.now()
        let feedback
        function visible(el) {
          if (
            !el?.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true,
            })
          )
            return false
          const rect = el.getBoundingClientRect()
          return rect.bottom > 0 && rect.top < innerHeight && rect.width > 0
        }
        function frame() {
          const dialog = document.querySelector('dialog[open]')
          const focused = document.activeElement
          let ready = false
          switch (step) {
            case 'open':
              if (visible(dialog)) feedback ??= performance.now() - start
              ready =
                dialog?.contains(focused) && focused.matches('input:enabled') && visible(focused)
              break
            case 'escape':
              if (!dialog) feedback ??= performance.now() - start
              ready = !dialog && focused.matches(selector)
              break
            case 'type':
            case 'search':
              ready =
                focused === target &&
                visible(target) &&
                target.value.length === initial.length + 1 &&
                target.value.includes('1')
              if (step === 'search')
                ready &&=
                  !document.querySelector('[aria-label="Edit Alpha"]') &&
                  !!document.querySelector('[aria-label="Edit Seed 1"]')
              break
            default:
              ready = target.ariaPressed === 'true' && visible(target)
              if (step === 'filter') ready &&= !document.querySelector('[aria-label="Edit Alpha"]')
              else {
                const list = document.querySelector('[aria-label="Edit Alpha"]')?.closest('ul')
                ready &&=
                  visible(list) &&
                  getComputedStyle(list).display === (step === 'grid' ? 'grid' : 'block')
              }
          }
          const elapsed = performance.now() - start
          if (ready) return resolve({ feedback: feedback ?? elapsed, ready: elapsed })
          if (elapsed > 5000) return resolve(null)
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      },
      { capture: true, once: true },
    )
  })
}

async function rendering(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics')
  return metrics
    .filter(({ name }) => ['LayoutDuration', 'RecalcStyleDuration'].includes(name))
    .reduce((total, m) => total + m.value * 1000, 0)
}

async function measure(page, cdp, step, selector) {
  const control = page.locator(selector)
  const key = step === 'escape' ? 'Escape' : ['search', 'type'].includes(step) ? '1' : null
  if (step === 'search') await control.focus()
  if (!key) await control.scrollIntoViewIfNeeded()
  const requests = []
  const track = (req) => {
    if (['fetch', 'xhr'].includes(req.resourceType())) requests.push(req)
  }
  await page.evaluate(observe, { step, selector, event: key ? 'keydown' : 'click' })
  writeFileSync(file, '')
  page.on('request', track)
  const before = await rendering(cdp)
  if (key) await page.keyboard.press(key)
  else await control.click()
  const sample = await page.evaluate(() => window.sample)
  if (!sample) throw Error('frame ' + step)
  sample.rendering = (await rendering(cdp)) - before
  page.off('request', track)
  sample.prefetches = requests.filter((req) => req.headers()['next-router-prefetch']).length
  sample.requests = requests.length - sample.prefetches
  sample.bytes = 0
  for (const req of requests) {
    const response = await req.response()
    if (req.method() !== 'GET' || !response?.ok() || (await response.finished()))
      throw Error('response')
    sample.bytes += (await req.sizes()).responseBodySize
  }
  const spans = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  sample.rows = spans.reduce((sum, [, , , rows]) => sum + (rows ?? 0), 0)
  Object.assign(sample, operationMetrics(spans))
  return sample
}

const dialogs = {
  settings: '[aria-label^="Household settings,"]',
  add: 'a[href="/inventory?add=1"]',
  edit: '[aria-label="Edit Alpha"]',
  bought: '[aria-label="Bought Alpha"]',
}

async function run(page, cdp, width, latency) {
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })
  for (const [flow, selector] of Object.entries({
    ...dialogs,
    controls: null,
  })) {
    await page.goto(app + (flow === 'bought' ? '/shopping-list' : '/inventory'), {
      waitUntil: 'networkidle',
    })
    const samples = {}
    async function record(step, target) {
      const result = await measure(page, cdp, step, target)
      checkInteractionReads(result, size, flow, step)
      ;(samples[step] ??= []).push(result)
    }
    for (let i = 0; i <= warm; i++) {
      if (selector) {
        await record('open', selector)
        await record('type', 'dialog[open] input:not([type=hidden])')
        await record('escape', selector)
      } else {
        const search = '[aria-label="Search products"]'
        await record('search', search)
        await page.locator(search).fill('')
        await record('filter', '[aria-label^="In stock ("]')
        await page.locator('[aria-label^="All products ("]').click()
        for (const view of ['Grid', 'List'])
          await record(view.toLowerCase(), '[aria-label="' + view + ' view"]')
      }
    }
    for (const [step, rows] of Object.entries(samples)) {
      console.log(
        JSON.stringify({
          size,
          width,
          latency,
          flow,
          step,
          warm,
          ...summarizeRows(rows),
        }),
      )
      if (warm >= 20) {
        checkBudget(
          rows.map((row) => row.ready),
          interactionLimit({ size, latency, flow, step }),
        )
      }
    }
  }
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await setup(page)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await cdp.send('Network.enable')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const latency of [0, 100]) await run(page, cdp, width, latency)
  }
} catch (error) {
  console.error(
    /^frame (open|type|search|filter|grid|list|escape)$|^unexpected interaction (requests|reads)$|^interaction p95 exceeded budget$|^fixture$|^response$/.test(
      error.message,
    )
      ? error.message
      : 'interaction profiler failed',
  )
  process.exitCode = 1
} finally {
  await browser.close()
}

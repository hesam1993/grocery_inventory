import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { confirmedSession } from '../../supabase/tests/helpers/confirmed-session.mjs'
import { checkReads, intervals, mutations, phases, summarize, wall } from './metrics.mjs'

const {
  APP_TEST_URL: app,
  SUPABASE_TEST_URL: url,
  SUPABASE_TEST_KEY: key,
  SUPABASE_TEST_ADMIN_KEY: adminKey,
  PROFILE_FILE: file,
} = process.env
const size = Number(process.env.PROFILE_PRODUCTS || 10)
const warm = Number(process.env.PROFILE_WARM || 20)
if (
  !file ||
  !Number.isFinite(Number(process.env.PROFILE_START)) ||
  ![10, 1001].includes(size) ||
  ![url, app].every((x) => new URL(x).hostname === '127.0.0.1') ||
  !Number.isInteger(warm) ||
  warm < 1 ||
  warm > 100
)
  throw Error('Expected local release environment, 10 or 1001 Products and 1–100 warm samples')

async function checked(call) {
  const { data, error } = await call
  if (error) throw Error('fixture')
  return data
}

async function setup(page) {
  const { supabase: db, cookie } = await confirmedSession({ url, key, adminKey }, 'Profiler')
  await checked(db.rpc('create_household', { p_name: 'Benchmark' }))
  const { house_id } = await checked(db.from('members').select('house_id').single())
  const { id } = await checked(db.from('categories').select('id').eq('name', 'Pantry').single())
  let target
  for (let i = 0; i < size; i++) {
    const product = await checked(
      db.rpc('create_product_with_stock', {
        p_household_id: house_id,
        p_category_id: id,
        p_unit: 'each',
        p_name: i ? 'Seed ' + i : 'Alpha',
        p_replenish: true,
        // At most 101 rounds of ten increments, plus the opening unit.
        p_minimum: '1050',
        p_target: '1100',
        p_opening_quantity: '1',
        p_request_id: crypto.randomUUID(),
      }),
    )
    if (!i) target = product
  }
  await page.context().addCookies(
    cookie()
      .split('; ')
      .map((pair) => {
        const i = pair.indexOf('=')
        return { name: pair.slice(0, i), value: pair.slice(i + 1), url: app }
      }),
  )
  return target
}

// Run in the browser. The first frame eligible to paint is a proxy for visual feedback.
function observe({ name, count, shopping, purchase }) {
  window.sample = new Promise((resolve) => {
    document.addEventListener(
      'click',
      () => {
        const start = performance.now()
        let feedback
        const pendingFrames = []
        let pendingStart
        const visible = (element) =>
          element?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        function frame() {
          const now = performance.now()
          const elapsed = now - start
          const pending = [...document.querySelectorAll('button:disabled,[role=status]')].some(
            (el) =>
              (el.textContent.trim() === 'Saving…' ||
                (el.ariaLabel === name && el.textContent.startsWith('Pending '))) &&
              visible(el) &&
              el.getBoundingClientRect().top < innerHeight &&
              el.getBoundingClientRect().bottom > 0,
          )
          if (pending) pendingStart ??= performance.timeOrigin + now
          else if (pendingStart !== undefined) {
            pendingFrames.push([pendingStart, performance.timeOrigin + now])
            pendingStart = undefined
          }
          const control = [...document.querySelectorAll('button[aria-label]')].find(
            (el) => el.ariaLabel === (purchase ? 'Bought ' : 'Restock ') + name && visible(el),
          )
          const row = control?.closest('li')
          const ready =
            control &&
            control.matches(':enabled') &&
            getComputedStyle(control).pointerEvents !== 'none' &&
            !control.closest('[inert]') &&
            !document.querySelector('dialog[open]') &&
            !pending &&
            [...row.querySelectorAll('span')].some((el) =>
              shopping
                ? el.textContent.startsWith(count + ' each left')
                : el.textContent === count + ' each',
            )
          if (pending || ready) feedback ??= performance.now() - start
          if (ready)
            return resolve({
              feedback,
              pendingFrames,
              readyAt: performance.timeOrigin + performance.now(),
              confirmed: performance.now() - start,
            })
          if (elapsed > 8000) return resolve(null)
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      },
      { once: true, capture: true },
    )
  })
}

async function measure(page, button, expected, taps, mutation) {
  await button.scrollIntoViewIfNeeded()
  await page.evaluate(observe, expected)
  // The UI can settle before Playwright delivers requestfinished for a streaming POST.
  // Wait for these responses only after recording the browser's confirmation time.
  const started = []
  const track = (req) => {
    if (['fetch', 'xhr'].includes(req.resourceType())) started.push(req)
  }
  writeFileSync(file, '')
  page.on('request', track)
  await button.click({ clickCount: taps })
  const result = await page.evaluate(() => window.sample)
  if (!result) throw Error('confirmation')
  page.off('request', track)
  const requests = await Promise.all(
    started.map(async (req) => {
      const response = await req.response()
      if (!response || (!response.ok() && response.status() !== 303)) {
        throw Error('browser request failed')
      }
      await response.finished()
      const { startTime, responseEnd } = req.timing()
      return [req.method() === 'POST' ? 'post' : 'get', startTime, startTime + responseEnd]
    }),
  )
  const spans = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  if (requests.filter(([op]) => op === 'post').length !== taps) throw Error('missing browser post')
  const timings = phases(spans, taps, mutation)
  if (timings.preflightSessionCalls) throw Error('unexpected preflight session')
  const lastWrite = spans.findLast(([op]) => mutations.has(op))
  const writeEnd = Number(process.env.PROFILE_START) + lastWrite[2]
  result.afterWrite = result.readyAt - writeEnd
  result.pendingAfterWrite = wall(
    result.pendingFrames.map(([start, end]) => [Math.max(start, writeEnd), end]),
  )
  delete result.pendingFrames
  delete result.readyAt
  result.rows = spans.reduce((total, [, , , rows]) => total + (rows ?? 0), 0)
  const all = [...spans, ...requests]
  for (const op of new Set(all.map(([name]) => name))) {
    const times = intervals(all, op)
    result[op] = wall(times)
    result[op + 'Calls'] = times.length
  }
  if (!result.proxy || !result.household_session_is_valid) throw Error('missing server timings')
  result.browser = wall(requests.map(([, a, b]) => [a, b]))
  return { ...result, ...timings }
}

async function run(page) {
  const target = await setup(page)
  const go = (path) => page.goto(app + path, { waitUntil: 'networkidle' })
  let name = 'Alpha',
    count = 1
  const stock = 'record_stock_movement'
  for (const [flow, path, taps, mutation] of [
    ['add', '/inventory', 1, 'create_product_with_stock'],
    ['rename', '/inventory', 1, 'edit_product_with_stock'],
    ['stock', '/inventory', 1, stock],
    ['single', '/inventory', 1, stock],
    ['burst', '/inventory', 3, stock],
    ['bought', '/shopping-list', 1, stock],
    ['shopping-single', '/shopping-list', 1, stock],
    ['shopping-burst', '/shopping-list', 3, stock],
  ]) {
    const purchase = flow === 'bought'
    const shopping = path === '/shopping-list'
    const rows = []
    for (let i = 0; i <= warm; i++) {
      let button
      if (flow === 'add' || flow === 'rename') {
        await go(path + (flow === 'add' ? '?add=1' : '?edit=' + target))
        const form = page.getByRole('dialog')
        name = flow === 'add' ? 'Extra ' + i : 'Alpha ' + i
        await form.getByLabel('Product name').fill(name)
        if (flow === 'add') await form.getByLabel('Category').selectOption({ label: 'Pantry' })
        button = form.getByRole('button', { name: 'Save product' })
      } else if (flow === 'stock' || purchase) {
        await go(path + (purchase ? '?restock=' : '?stock=') + target)
        if (!shopping) await page.getByLabel('Movement').selectOption('restock')
        await page.locator('#stock-amount').fill('1')
        button = page.getByRole('button', {
          name: shopping ? 'Confirm purchase' : 'Save stock movement',
        })
        count++
      } else {
        if (i === 0) await go(path)
        button = page.getByRole('button', { name: 'Restock ' + name, exact: true })
        count += taps
      }
      const sample = await measure(
        page,
        button,
        { name, count: flow === 'add' ? 0 : count, shopping, purchase },
        taps,
        mutation,
      )
      checkReads(sample, size + (flow === 'add' ? i : warm) + 1, taps, shopping)
      rows.push(sample)
    }
    const metrics = Object.fromEntries(
      [...new Set(rows.flatMap(Object.keys))].map((k) => [
        k,
        summarize(rows.map((r) => r[k] ?? 0)),
      ]),
    )
    console.log(JSON.stringify({ flow, size, warm, metrics }))
  }
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(6000)
  await run(page)
} catch (error) {
  console.error(
    'Profile failed',
    [
      'unexpected form render',
      'unexpected list reads',
      'fixture',
      'confirmation',
      'missing acknowledgment',
      'missing browser post',
      'browser request failed',
      'missing server timings',
      'incomplete action',
      'ambiguous session',
      'unexpected preflight session',
    ].includes(error.message)
      ? error.message
      : 'browser or server unavailable',
  )
  process.exitCode = 1
} finally {
  await browser.close()
}

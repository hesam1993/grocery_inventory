import { readFileSync } from 'node:fs'

// Runs before the document paints, and again from the capturing click listener.
export function install() {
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
      let usable,
        feedback,
        since,
        fallback = 0
      function frame() {
        const now = performance.now()
        const elapsed = now - start
        const loading = [...document.querySelectorAll('p')].some(
          (el) =>
            /^(Loading (your dashboard|inventory|shopping list|activity)|Checking household access)/.test(
              el.textContent.trim(),
            ) && visible(el),
        )
        if (loading || shown(`header a[href="${path}"][aria-busy="true"]`)) feedback ??= elapsed
        if (loading) {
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
          usable ??= elapsed
          if (
            path !== '/' ||
            (shown('#reminder-summary') &&
              shown('#overview-household') &&
              shown('main ol li') &&
              shown('button[aria-label="Dismiss"]'))
          ) {
            return resolve({
              feedback: feedback ?? usable,
              fallback,
              usable,
              complete: elapsed,
              started: performance.timeOrigin + start,
            })
          }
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

// A previous document's networkidle state can survive a client transition.
export function observeTraffic(page, file, record, { allowFailed = false } = {}) {
  let invalid = false
  const pending = new Set()
  let lastActivity = 0
  page.on('request', (req) => {
    if (['document', 'fetch', 'xhr'].includes(req.resourceType())) pending.add(req)
  })
  page.on('requestfailed', (req) => {
    if (!pending.delete(req)) return
    if (!allowFailed) invalid = true
    lastActivity = Date.now()
  })
  page.on('requestfinished', async (req) => {
    if (!pending.has(req)) return
    try {
      await record(req)
    } catch {
      // Do not surface response bodies, headers or URLs in profiler errors.
      invalid = true
    } finally {
      pending.delete(req)
      lastActivity = Date.now()
    }
  })
  return async function settledSpans() {
    const ready = Date.now()
    lastActivity = ready
    while (pending.size || Date.now() - lastActivity < 300) {
      if (Date.now() - ready > 10000) throw Error('traffic did not settle')
      await page.waitForTimeout(25)
    }
    if (invalid) throw Error('unexpected response or private prefetch')
    return readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  }
}

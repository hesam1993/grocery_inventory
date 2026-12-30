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

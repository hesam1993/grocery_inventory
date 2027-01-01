export function summarize([first, ...warm]) {
  if (!warm.length) throw Error('Need at least one warm observation')
  warm.sort((a, b) => a - b)
  const middle = Math.floor(warm.length / 2)
  return [
    first,
    warm.length % 2 ? warm[middle] : (warm[middle - 1] + warm[middle]) / 2,
    warm[Math.ceil(warm.length * 0.95) - 1],
  ].map((n) => Number(n.toFixed(1)))
}

export function wall(intervals) {
  let total = 0,
    end = 0
  for (const [start, stop] of intervals.toSorted((a, b) => a[0] - b[0])) {
    total += Math.max(0, stop - Math.max(end, start))
    end = Math.max(end, stop)
  }
  return total
}

export const mutations = new Set([
  'create_product_with_stock',
  'edit_product_with_stock',
  'record_stock_movement',
])

export function intervals(spans, op) {
  return spans.filter(([name]) => name === op).map(([, start, end]) => [start, end])
}

export function phases(spans, taps, expectedMutation = 'record_stock_movement') {
  const actions = intervals(spans, 'action')
  const navigation = intervals(spans, 'navigation')
  const sessions = intervals(spans, 'household_session_is_valid')
  const writes = spans.filter(([name]) => mutations.has(name))
  if (
    writes.length !== taps ||
    actions.length !== taps ||
    writes.some(([op]) => op !== expectedMutation)
  )
    throw Error('missing acknowledgment')
  const before = [],
    refresh = [],
    checks = []
  // The tap queue serializes writes, but earlier responses can keep streaming.
  // Match by start order, never by the order in which the streams finish.
  actions.sort(([a], [b]) => a - b)
  writes.sort((a, b) => a[1] - b[1])
  for (const [i, [a, b]] of actions.entries()) {
    const [, start, end] = writes[i]
    if (start < a || end > b) throw Error('incomplete action')
    before.push([a, start])
    refresh.push([end, b])
    // A protected mutation may have no standalone session check. Never assign
    // an overlapping render's check to a write when the timing is ambiguous.
    const candidates = sessions.filter(([s, e]) => s >= a && e <= start)
    if (candidates.length > 1 || checks.includes(candidates[0])) throw Error('ambiguous session')
    checks.push(...candidates)
  }
  return {
    beforeWrite: wall(before),
    preflightSession: wall(checks),
    preflightSessionCalls: checks.length,
    refresh: wall(refresh),
    concurrentActions: actions.reduce((sum, [a, b]) => sum + b - a, 0) - wall(actions),
    overlap: wall(actions) + wall(navigation) - wall([...actions, ...navigation]),
    backend: wall(
      spans
        .filter(([op]) => !['proxy', 'navigation', 'action'].includes(op))
        .map(([, a, b]) => [a, b]),
    ),
  }
}

// Check each sample so a duplicate render can't hide below the median.
export function checkReads(sample, products, taps, shopping) {
  if (sample.membersCalls !== taps || sample.categoriesCalls || sample.stock_historyCalls) {
    throw Error('unexpected form render')
  }
  const reads = shopping ? sample.shopping_listCalls : sample.productsCalls
  const otherReads = shopping ? sample.productsCalls : sample.shopping_listCalls
  if (otherReads) throw Error('unexpected list reads')
  if (reads !== taps * (Math.floor(products / 1000) + 1) || sample.rows !== products * taps) {
    throw Error('unexpected list reads')
  }
}

export const pageReads = new Set([
  'latest_pantry_action',
  'products',
  'shopping_list',
  'categories',
  'stock_history',
  'list_household_members',
  'reminder_settings',
  'household_activity',
  'household_invitations',
  'read',
])

export const dataApiOperations = new Set([
  'household_session_is_valid',
  'members',
  ...pageReads,
  ...mutations,
  'create_household',
  'redeem_household_invitation',
  'unsubscribe_reminder_digest',
  'create_household_invitation',
  'revoke_household_invitation',
  'households',
  'change_household_membership',
  'set_reminder_time_zone',
  'set_reminder_consent',
  'change_product_archive',
  'undo_pantry_action',
  'dismiss_pantry_action',
])

export function operationMetrics(spans) {
  const result = { dataApiCalls: spans.filter(([op]) => dataApiOperations.has(op)).length }
  for (const op of new Set(spans.map(([name]) => name))) {
    const times = intervals(spans, op)
    result[op] = wall(times)
    result[op + 'Calls'] = times.length
  }
  return result
}

export function navigationMetrics(spans) {
  const result = operationMetrics(spans)
  const reads = spans.filter(([op]) => pageReads.has(op)).map(([, a, b]) => [a, b])
  result.reads = wall(reads)
  result.readOverlap = reads.reduce((sum, [a, b]) => sum + b - a, 0) - result.reads
  return result
}

export function summarizeRows(rows) {
  return Object.fromEntries(
    [...new Set(rows.flatMap(Object.keys))].map((key) => [
      key,
      summarize(rows.map((row) => row[key] ?? 0)),
    ]),
  )
}

export const routes = ['/inventory', '/shopping-list', '/activity', '/']

export function routeName(url) {
  const { pathname, searchParams } = new URL(url)
  searchParams.delete('_rsc')
  if (searchParams.size) return 'other'
  if (pathname === '/household-access') return 'access'
  return routes.includes(pathname) ? pathname : 'other'
}

export function prefetchMetrics(transfers, background) {
  const backgroundQueries = background.filter(
    ([name]) =>
      pageReads.has(name) ||
      mutations.has(name) ||
      ['auth', 'members', 'household_session_is_valid', 'action'].includes(name),
  ).length
  if (backgroundQueries) throw Error('unexpected background data access')
  let shellBytes = 0,
    shellRequests = 0,
    navigationBytes = 0
  for (const { prefetch, bytes } of transfers) {
    if (prefetch) {
      shellRequests++
      shellBytes += bytes
    } else navigationBytes += bytes
  }
  return { shellBytes, shellRequests, navigationBytes, backgroundQueries }
}

export function checkInteraction(sample, expectsNavigation) {
  const { feedback, ready } = sample
  if (!Number.isFinite(feedback) || !Number.isFinite(ready) || feedback < 0 || ready < feedback)
    throw Error('invalid interaction timing')

  for (const key of [
    'requests',
    'navigationCalls',
    'membersCalls',
    'household_session_is_validCalls',
  ]) {
    const expected =
      Number(expectsNavigation) + (key === 'navigationCalls' ? (sample.prefetches ?? 0) : 0)
    if ((sample[key] ?? 0) !== expected) throw Error('unexpected interaction requests')
  }
}

export function checkBudget(values, limit) {
  if (summarize(values)[2] > limit) throw Error('interaction p95 exceeded budget')
}

export function interactionLimit({ size, latency, flow, step }) {
  if (step === 'type') return 50
  if (flow === 'settings' || flow === 'controls') {
    if (size === 10) return 50
    return ['grid', 'list'].includes(step) ? 250 : 100
  }
  return (size === 10 ? 100 : 250) + latency
}

export function checkInteractionReads(sample, size, flow, step) {
  const routed = ['add', 'edit', 'bought'].includes(flow) && step !== 'type'
  checkInteraction(sample, routed)
  const pages = routed ? Math.floor(size / 1000) + 1 : 0
  const detail = Number(flow === 'edit' && step === 'open')
  if (
    (sample.prefetches ?? 0) > Number(routed && step === 'open') ||
    (sample.productsCalls ?? 0) !== (flow === 'bought' ? 0 : pages + detail) ||
    (sample.shopping_listCalls ?? 0) !== (flow === 'bought' ? pages : 0) ||
    sample.rows !== (routed ? size + detail : 0)
  )
    throw Error('unexpected interaction reads')
}

export function checkVerification(sample) {
  if (
    sample.accessCalls !== 1 ||
    sample.claimsCalls !== 2 ||
    sample.membersCalls !== 2 ||
    sample.household_session_is_validCalls !== 2
  )
    throw Error('unexpected verification count')
}

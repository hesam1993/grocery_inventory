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

const mutations = new Set([
  'create_product_with_stock',
  'edit_product_with_stock',
  'record_stock_movement',
])

export function phases(spans, taps) {
  const intervals = (op) =>
    spans.filter(([name]) => name === op).map(([, start, end]) => [start, end])
  const actions = intervals('action')
  const navigation = intervals('navigation')
  const sessions = intervals('household_session_is_valid')
  const writes = spans.filter(([name]) => mutations.has(name))
  if (writes.length !== taps || actions.length !== taps) throw Error('missing acknowledgment')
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
    checks.push(...sessions.filter(([s, e]) => s >= a && e <= start))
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

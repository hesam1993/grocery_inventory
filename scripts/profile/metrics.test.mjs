import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkBudget,
  interactionLimit,
  checkInteraction,
  checkVerification,
  checkInteractionReads,
  prefetchMetrics,
  routeName,
  navigationMetrics,
  phases,
  summarize,
  wall,
} from './metrics.mjs'

test('first observation is excluded from warm median and nearest-rank p95', () => {
  assert.deepEqual(
    summarize([500, ...Array.from({ length: 20 }, (_, i) => 20 - i)]),
    [500, 10.5, 19],
  )
})

test('wall time counts concurrent work only once, including nested calls', () => {
  assert.equal(
    wall([
      [10, 20],
      [1, 5],
      [2, 4],
      [4, 7],
      [18, 23],
    ]),
    19,
  )
})

test('distinguishes overlapping navigation and counts each pre-write check in a burst', () => {
  const result = phases(
    [
      ['action', 0, 50],
      ['household_session_is_valid', 2, 5],
      ['record_stock_movement', 8, 12],
      ['household_session_is_valid', 14, 20],
      ['navigation', 30, 60],
      ['action', 65, 110],
      ['household_session_is_valid', 68, 75],
      ['record_stock_movement', 76, 85],
    ],
    2,
  )
  assert.equal(result.beforeWrite, 19)
  assert.equal(result.preflightSession, 10)
  assert.equal(result.refresh, 63)
  assert.equal(result.overlap, 20)
  assert.equal(result.backend, 29)
})

test('later tap can complete before the previous action finishes streaming', () => {
  const result = phases(
    [
      ['household_session_is_valid', 1, 3],
      ['record_stock_movement', 5, 9],
      ['household_session_is_valid', 12, 14],
      ['record_stock_movement', 16, 20],
      ['action', 11, 25],
      ['action', 0, 30],
    ],
    2,
  )
  assert.equal(result.refresh, 21)
  assert.equal(result.concurrentActions, 14)
  assert.equal(result.beforeWrite, 10)
})

test('rejects a render check overlapping a later tap with ambiguous session timing', () => {
  assert.throws(
    () =>
      phases(
        [
          ['action', 0, 30],
          ['household_session_is_valid', 1, 3],
          ['record_stock_movement', 5, 9],
          ['action', 11, 35],
          ['household_session_is_valid', 13, 15],
          ['household_session_is_valid', 12, 17],
          ['record_stock_movement', 18, 20],
        ],
        2,
      ),
    /ambiguous session/,
  )
})

test('a protected write needs no separate session RPC before the mutation', () => {
  const result = phases(
    [
      ['action', 0, 30],
      ['record_stock_movement', 5, 10],
      ['household_session_is_valid', 12, 16],
    ],
    1,
  )
  assert.equal(result.preflightSessionCalls, 0)
  assert.equal(result.beforeWrite, 5)
})

test('a product edit cannot count as the third stock tap acknowledgment', () => {
  const spans = [
    ['action', 0, 30],
    ['record_stock_movement', 5, 9],
    ['action', 10, 40],
    ['record_stock_movement', 15, 19],
    ['action', 20, 50],
    ['edit_product_with_stock', 25, 29],
  ]
  assert.throws(() => phases(spans, 3), /missing acknowledgment/)
})

test('a single Restock must also match its stock movement RPC', () => {
  const spans = [
    ['action', 0, 30],
    ['edit_product_with_stock', 5, 9],
  ]
  assert.throws(() => phases(spans, 1, 'record_stock_movement'), /missing acknowledgment/)
  assert.equal(phases(spans, 1, 'edit_product_with_stock').beforeWrite, 5)
})

test('navigation separates concurrent reads from claims and nested server work', () => {
  const report = navigationMetrics([
    ['navigation', 0, 40],
    ['proxy', 1, 5],
    ['claims', 2, 4],
    ['household_session_is_valid', 8, 10],
    ['members', 10, 14],
    ['products', 14, 23],
    ['shopping_list', 16, 25],
  ])
  assert.equal(report.reads, 11)
  assert.equal(report.readOverlap, 7)
  assert.equal(report.membersCalls, 1)
  assert.equal(report.claims, 2)
  assert.equal(report.navigation, 40)
})

test('only bare pantry destinations count as route prefetches', () => {
  assert.equal(routeName('http://127.0.0.1/inventory?_rsc=test'), '/inventory')
  assert.equal(routeName('http://127.0.0.1/inventory?stock=sample&_rsc=test'), 'other')
  assert.equal(routeName('http://127.0.0.1/household-access'), 'access')
  assert.equal(routeName('http://127.0.0.1/unrelated'), 'other')
})

test('prefetch samples separate shell traffic from click bytes and reject background data access', () => {
  const transfers = [
    { prefetch: true, bytes: 301 },
    { prefetch: true, bytes: 99 },
    { prefetch: false, bytes: 1200 },
  ]
  assert.deepEqual(prefetchMetrics(transfers, [['proxyClaims', 1, 2]]), {
    shellBytes: 400,
    shellRequests: 2,
    navigationBytes: 1200,
    backgroundQueries: 0,
  })
  for (const op of [
    'auth',
    'members',
    'household_session_is_valid',
    'products',
    'record_stock_movement',
    'action',
  ]) {
    assert.throws(() => prefetchMetrics([], [[op, 1, 2]]), /background/)
  }
})

test('dialog feedback must precede or coincide with a finite usable frame', () => {
  checkInteraction({ feedback: 12, ready: 32 }, false)
  for (const ready of [10, NaN, Infinity, undefined]) {
    assert.throws(() => checkInteraction({ feedback: 12, ready }, false), /timing/)
  }
})

test('rejects duplicate access checks and network work on local controls per sample', () => {
  const sample = {
    feedback: 4,
    ready: 19,
    requests: 1,
    navigationCalls: 1,
    membersCalls: 1,
    household_session_is_validCalls: 1,
  }
  checkInteraction(sample, true)
  assert.throws(() => checkInteraction(sample, false), /requests/)
  for (const key of [
    'requests',
    'navigationCalls',
    'membersCalls',
    'household_session_is_validCalls',
  ]) {
    for (const count of [0, 2])
      assert.throws(() => checkInteraction({ ...sample, [key]: count }, true), /requests/)
  }
})

test('warm p95 guard allows a slow first visit and one outlier in twenty repeats', () => {
  const repeats = Array(18).fill(16)
  checkBudget([900, ...repeats, 50, 90], 50)
  assert.throws(() => checkBudget([1, ...repeats, 51, 90], 50), /p95/)
})

test('allows an additional shell GET only when observed as a prefetch', () => {
  checkInteraction({ feedback: 4, ready: 8, prefetches: 1, navigationCalls: 1 }, false)
})

test('only routed steps receive extra time for browser latency', () => {
  const profile = { size: 1001, latency: 100, flow: 'add', step: 'open' }
  assert.equal(interactionLimit(profile), 350)
  assert.equal(interactionLimit({ ...profile, step: 'type' }), 50)
  assert.equal(interactionLimit({ ...profile, flow: 'settings' }), 100)
  assert.equal(interactionLimit({ ...profile, size: 10 }), 200)
})

test('limits shell requests and checks paged reads including the Edit detail', () => {
  const routed = {
    feedback: 4,
    ready: 8,
    membersCalls: 1,
    household_session_is_validCalls: 1,
    requests: 1,
    navigationCalls: 1,
  }
  const edit = { ...routed, navigationCalls: 2, productsCalls: 3, rows: 1002, prefetches: 1 }
  checkInteractionReads(edit, 1001, 'edit', 'open')
  for (const extra of [
    { productsCalls: 4 },
    { shopping_listCalls: 1 },
    { prefetches: 2, navigationCalls: 3 },
    { rows: 1001 },
  ])
    assert.throws(() => checkInteractionReads({ ...edit, ...extra }, 1001, 'edit', 'open'), /reads/)
  checkInteractionReads({ ...routed, shopping_listCalls: 1, rows: 10 }, 10, 'bought', 'escape')
  assert.throws(
    () => checkInteractionReads({ feedback: 1, ready: 2, rows: 1002 }, 1001, 'edit', 'type'),
    /reads/,
  )
})

test('counts one pre-request check per Data API call, including the session RPC but excluding Auth and Next spans', () => {
  const spans = [
    ['proxy', 0, 4],
    ['auth', 1, 3],
    ['claims', 4, 5],
    ['render', 4, 28],
    ['household_session_is_valid', 5, 10],
    ['members', 10, 14],
    ['products', 14, 20],
    ['record_stock_movement', 21, 27],
  ]
  assert.equal(navigationMetrics(spans).dataApiCalls, 4)
})

test('focus and reconnect verify both the endpoint and fresh render on every sample', () => {
  const sample = {
    accessCalls: 1,
    claimsCalls: 2,
    membersCalls: 2,
    household_session_is_validCalls: 2,
  }
  checkVerification(sample)
  for (const key of Object.keys(sample)) {
    assert.throws(() => checkVerification({ ...sample, [key]: sample[key] - 1 }), /verification/)
    assert.throws(() => checkVerification({ ...sample, [key]: sample[key] + 1 }), /verification/)
  }
})

test('counts Household actions separately from their protected refresh', () => {
  const sample = navigationMetrics([
    ['action', 0, 45],
    ['household_session_is_valid', 1, 5],
    ['create_household_invitation', 6, 10],
    ['render', 10, 45],
    ['household_session_is_valid', 11, 15],
    ['members', 16, 20],
    ['household_invitations', 21, 30],
  ])
  assert.equal(sample.dataApiCalls, 5)
  assert.equal(sample.create_household_invitationCalls, 1)
  assert.equal(sample.household_session_is_validCalls, 2)
})

test('counts setup, redemption and anonymous unsubscribe separately from active sessions', () => {
  const calls = navigationMetrics([
    ['create_household', 0, 3],
    ['redeem_household_invitation', 3, 6],
    ['unsubscribe_reminder_digest', 6, 7],
  ])
  assert.equal(calls.dataApiCalls, 3)
  assert.equal(calls.household_session_is_validCalls, undefined)
})

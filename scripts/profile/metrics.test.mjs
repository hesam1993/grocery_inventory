import assert from 'node:assert/strict'
import test from 'node:test'
import { phases, summarize, wall } from './metrics.mjs'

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
      ['record_stock_movement', 5, 9],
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

import { startTransition, useEffect, useRef, useState } from 'react'

import { stepStock, type StepMovement, type ProductActionResult } from './actions'
import { parseQuantity, type StockUnit } from './stock-units'

export type StockContext = { householdId: number; actorId: string }
type Product = { id: number; name: string; unit: string }
type Tap = StockContext & {
  productId: number
  unit: string
  name: string
  movement: StepMovement
  requestId: string
}
type State = {
  queue: Tap[]
  failures: string[]
  saved?: string
  retry?: { message: string; checking: boolean }
}

const initial: State = { queue: [], failures: [] }

function settle(state: State, result: ProductActionResult): State {
  const [request, ...queue] = state.queue
  if (result.status === 'saved') {
    return { ...state, retry: undefined, queue, saved: request.name + ' stock updated.' }
  }
  const message = request.name + ': ' + ('message' in result ? result.message : 'Change failed.')
  if (result.status === 'unconfirmed' || result.status === 'session-expired') {
    return { ...state, retry: { message, checking: false } }
  }
  return {
    ...state,
    retry: undefined,
    queue,
    failures: [...new Set([...state.failures, message])],
  }
}

export function useStockSteps() {
  const [{ queue, failures, saved, retry }, setState] = useState(initial)
  const sent = useRef<Tap | null>(null)
  const next = queue[0]
  const pending = !!next && (!retry || retry.checking)
  const message = [...failures, saved, retry?.message].filter(Boolean).join(' ')

  // Commit each acknowledgment with its refreshed list before sending the next tap.
  useEffect(() => {
    if (!pending || sent.current === next) return
    sent.current = next
    startTransition(async () => {
      const result = await stepStock(next).catch(() => ({
        status: 'unconfirmed' as const,
        message: 'Could not confirm the change.',
      }))
      startTransition(() => setState((state) => settle(state, result)))
    })
  }, [next, pending])

  useEffect(() => {
    if (!message || next) return
    const timeout = setTimeout(
      () => setState((state) => (state.queue.length ? state : initial)),
      failures.length ? 8000 : 3000,
    )
    return () => clearTimeout(timeout)
  }, [message, next, failures])

  function projected(product: Product & { quantity: string }) {
    if (retry && next.productId === product.id) {
      return { label: retry.checking ? 'Checking stock…' : 'Unconfirmed' }
    }
    let value: bigint | undefined
    for (const tap of queue) {
      if (tap.productId !== product.id || tap.unit !== product.unit) continue
      if (value === undefined) {
        value = parseQuantity(product.quantity, product.unit as StockUnit)?.thousandths
        if (value === undefined) return
      }
      const step = product.unit === 'g' || product.unit === 'mL' ? BigInt(50000) : BigInt(1000)
      value = tap.movement === 'restock' ? value + step : value > step ? value - step : BigInt(0)
    }
    if (value === undefined) return
    const fraction = String(value % BigInt(1000))
      .padStart(3, '0')
      .replace(/0+$/, '')
    const quantity = String(value / BigInt(1000)) + (fraction ? '.' + fraction : '')
    return { quantity, label: `Pending ${quantity} ${product.unit}` }
  }

  function resume() {
    if (!navigator.onLine || !retry || retry.checking) return
    sent.current = null
    setState((state) => ({ ...state, retry: { ...retry, checking: true } }))
  }

  function tap(context: StockContext, product: Product, movement: StepMovement) {
    if (!navigator.onLine || retry) return
    const request = {
      ...context,
      productId: product.id,
      name: product.name,
      unit: product.unit,
      movement,
      requestId: crypto.randomUUID(),
    }
    setState((state) => ({ ...state, queue: [...state.queue, request] }))
  }
  return {
    tap,
    projected,
    message: pending
      ? [...failures, 'Updating stock…'].join(' ')
      : failures.length || retry
        ? message
        : '',
    error: failures.length > 0 || (!!retry && !pending),
    paused: !!retry,
    retry: retry && !retry.checking ? resume : undefined,
  }
}

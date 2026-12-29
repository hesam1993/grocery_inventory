import { startTransition, useActionState, useEffect, useState } from 'react'

import { parseQuantity, stockUnits } from './stock-units'
import { stepStock, type StepMovement } from './actions'

export type StockContext = { householdId: number; actorId: string }
type Product = { id: number; name: string; unit: string }
type Tap = StockContext & {
  productId: number
  unit: string
  name: string
  movement: StepMovement
  requestId: string
}
type Feedback = {
  failures: string[]
  saved?: string
  retry?: { message: string; queue: Tap[] }
}

// React serializes taps. Pause behind an uncertain result so a retry keeps the original order.
async function applyTap(
  previous: Feedback,
  action: Tap | 'retry' | 'clear',
  settle: (tap: Tap, quantity?: string, failure?: string) => void,
): Promise<Feedback> {
  if (action === 'clear') return previous.retry ? previous : { failures: [] }
  if (action !== 'retry' && previous.retry) {
    const { message, queue } = previous.retry
    return { ...previous, retry: { message, queue: [...queue, action] } }
  }

  const queue = action === 'retry' ? (previous.retry?.queue ?? []) : [action]
  const failures = new Set(previous.failures)
  let saved = previous.saved
  for (const [index, request] of queue.entries()) {
    const result = await stepStock(request).catch(() => ({
      status: 'unconfirmed' as const,
      message: 'Could not confirm the change.',
    }))
    if (result.status === 'saved') {
      settle(request, result.quantity)
      saved = request.name + ' stock updated.'
      continue
    }
    const message = request.name + ': ' + ('message' in result ? result.message : 'Change failed.')
    if (result.status === 'unconfirmed' || result.status === 'session-expired') {
      return { failures: [...failures], saved, retry: { message, queue: queue.slice(index) } }
    }
    settle(request, result.status === 'error' ? result.quantity : undefined, message)
    failures.add(message)
  }
  return { failures: [...failures], saved }
}

// Mirror the database step in thousandths. Each consume stops at zero.
function projectedStock(quantity: string, unit: string, taps: Tap[]) {
  const stockUnit = stockUnits.find((candidate) => candidate === unit)
  const parsed = stockUnit && parseQuantity(quantity, stockUnit)
  if (!parsed) return
  let balance = parsed.thousandths
  const step = BigInt(unit === 'g' || unit === 'mL' ? 50000 : 1000)
  for (const tap of taps) {
    if (tap.movement === 'restock') balance += step
    else balance = balance > step ? balance - step : BigInt(0)
  }
  const digits = balance.toString().padStart(4, '0')
  return (digits.slice(0, -3) + '.' + digits.slice(-3)).replace(/\.?0+$/, '')
}

export function useStockSteps() {
  // Server-rendered rows may arrive together at the end of a burst. Rebase
  // only the remaining taps on each receipt while the next request is in flight.
  const [taps, setTaps] = useState<Tap[]>([])
  const [receipts, setReceipts] = useState(new Map<number, string>())
  const [failure, setFailure] = useState('')
  function settle(request: Tap, quantity?: string, failure?: string) {
    if (failure) setFailure(failure)
    setTaps((queue) => queue.filter((tap) => tap.requestId !== request.requestId))
    if (quantity !== undefined) {
      setReceipts((previous) => new Map(previous).set(request.productId, quantity))
    }
  }
  const [feedback, dispatch, pending] = useActionState<Feedback, Tap | 'retry' | 'clear'>(
    (previous, action) => applyTap(previous, action, settle),
    { failures: [] },
  )
  const { failures, saved, retry } = feedback
  const message = [...failures, saved, retry?.message].filter(Boolean).join(' ')
  useEffect(() => {
    if (!message || retry || pending) return
    const timeout = setTimeout(
      () => startTransition(() => dispatch('clear')),
      failures.length ? 8000 : 3000,
    )
    return () => clearTimeout(timeout)
  }, [message, retry, pending, failures, dispatch])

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
    if (!pending) {
      setReceipts(new Map())
      setFailure('')
    }
    setTaps((queue) => [...queue, request])
    startTransition(() => dispatch(request))
  }
  return {
    tap,
    paused: !!retry,
    receipts: pending && !retry ? receipts : undefined,
    preview(product: Product & { quantity: string }) {
      const row = taps.filter((tap) => tap.productId === product.id)
      if (!row.length) return {}
      if (retry?.queue[0]?.productId === product.id) {
        return { pending: pending ? 'Checking stock…' : 'Unconfirmed' }
      }
      const projected = projectedStock(product.quantity, product.unit, row)
      return {
        projected,
        pending: projected ? 'Pending ' + projected + ' ' + product.unit : 'Pending change',
      }
    },
    message: pending ? failure : failures.length || retry ? message : '',
    retry: !pending && retry ? () => startTransition(() => dispatch('retry')) : undefined,
  }
}

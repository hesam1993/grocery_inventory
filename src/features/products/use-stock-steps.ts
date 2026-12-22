import { startTransition, useActionState, useEffect } from 'react'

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
async function applyTap(previous: Feedback, action: Tap | 'retry' | 'clear'): Promise<Feedback> {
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
      saved = request.name + ' stock updated.'
      continue
    }
    const message = request.name + ': ' + ('message' in result ? result.message : 'Change failed.')
    if (result.status === 'unconfirmed' || result.status === 'session-expired') {
      return { failures: [...failures], saved, retry: { message, queue: queue.slice(index) } }
    }
    failures.add(message)
  }
  return { failures: [...failures], saved }
}

export function useStockSteps() {
  const [feedback, dispatch, pending] = useActionState(applyTap, { failures: [] })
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
    const request = {
      ...context,
      productId: product.id,
      name: product.name,
      unit: product.unit,
      movement,
      requestId: crypto.randomUUID(),
    }
    startTransition(() => dispatch(request))
  }
  return {
    tap,
    message: pending ? 'Updating stock…' : failures.length || retry ? message : '',
    error: !pending && (failures.length > 0 || !!retry),
    retry: !pending && retry ? () => startTransition(() => dispatch('retry')) : undefined,
  }
}

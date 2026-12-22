import { startTransition, useActionState, useEffect, useState } from 'react'

import { stepStock } from './actions'

export type StockContext = { householdId: number; actorId: string }
type Product = { id: number; name: string; unit: string }
type Tap = StockContext & {
  productId: number
  unit: string
  name: string
  movement: 'consume' | 'restock'
  requestId: string
}
type Feedback = { message: string; error?: boolean; remaining?: Tap[] }

// React serializes taps. Pause behind an uncertain result so a retry keeps the original order.
async function applyTap(previous: Feedback, tap: Tap | null): Promise<Feedback> {
  if (tap && previous.remaining) return { ...previous, remaining: [...previous.remaining, tap] }
  const queue = tap ? [tap] : (previous.remaining ?? [])
  let feedback = previous
  for (const [index, request] of queue.entries()) {
    const result = await stepStock(request).catch(() => ({
      status: 'unconfirmed' as const,
      message: 'Could not confirm the change.',
    }))
    if (result.status === 'unconfirmed' || result.status === 'session-expired') {
      return {
        message: request.name + ': ' + result.message,
        error: true,
        remaining: queue.slice(index),
      }
    }
    feedback =
      result.status === 'saved'
        ? { message: request.name + ' stock updated.' }
        : {
            message:
              request.name + ': ' + ('message' in result ? result.message : 'Change failed.'),
            error: true,
          }
  }
  return feedback
}

export function useStockSteps() {
  const [feedback, dispatch, pending] = useActionState(applyTap, {
    message: '',
  })
  const [dismissed, dismiss] = useState<Feedback>()
  useEffect(() => {
    if (!feedback.message || feedback.remaining || pending) return
    const timeout = setTimeout(() => dismiss(feedback), feedback.error ? 8000 : 3000)
    return () => clearTimeout(timeout)
  }, [feedback, pending])

  function tap(context: StockContext, product: Product, movement: Tap['movement']) {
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
    message: pending ? 'Updating stock…' : dismissed === feedback ? '' : feedback.message,
    error: !pending && feedback.error,
    retry: !pending && feedback.remaining ? () => startTransition(() => dispatch(null)) : undefined,
  }
}

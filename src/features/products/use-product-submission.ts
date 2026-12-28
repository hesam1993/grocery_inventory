'use client'

import { unstable_rethrow } from 'next/navigation'
import { useActionState, useRef } from 'react'

import type { ProductActionResult } from './actions'

export function useProductSubmission(save: (data: FormData) => Promise<ProductActionResult>) {
  const request = useRef<FormData | null>(null)
  const submitting = useRef(false)
  const [result, dispatch, pending] = useActionState(
    async (_previous: ProductActionResult, data: FormData) => {
      let result: ProductActionResult
      try {
        result = await save(data)
      } catch (error) {
        unstable_rethrow(error)
        result = {
          status: 'unconfirmed',
          message: 'We could not confirm the save. Retry to check the same request.',
        }
      }

      if (result.status !== 'unconfirmed' && result.status !== 'session-expired') {
        request.current = null
      }
      submitting.current = false
      return result
    },
    { status: 'idle' },
  )

  function action(data: FormData) {
    if (submitting.current || !navigator.onLine) return

    submitting.current = true
    if (!request.current) {
      data.set('requestId', crypto.randomUUID())
      request.current = data
    }
    dispatch(request.current)
  }

  const retry = result.status === 'unconfirmed' || result.status === 'session-expired'
  return { action, result, retry, pending }
}

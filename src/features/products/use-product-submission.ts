'use client'

import { useRouter } from 'next/navigation'
import { useActionState, useRef } from 'react'

import type { ProductActionResult } from './actions'

export function useProductSubmission(
  save: (data: FormData) => Promise<ProductActionResult>,
  destination: string,
) {
  const router = useRouter()
  const request = useRef<FormData | null>(null)
  const submitting = useRef(false)
  const [result, dispatch, pending] = useActionState(
    async (_previous: ProductActionResult, data: FormData) => {
      let result: ProductActionResult
      try {
        result = await save(data)
      } catch {
        result = {
          status: 'unconfirmed',
          message: 'We could not confirm the save. Retry to check the same request.',
        }
      }

      if (result.status !== 'unconfirmed') {
        request.current = null
      }
      if (result.status === 'saved') {
        router.replace(destination)
      } else {
        submitting.current = false
      }
      return result
    },
    { status: 'idle' },
  )

  function action(data: FormData) {
    if (submitting.current) return

    submitting.current = true
    if (!request.current) {
      data.set('requestId', crypto.randomUUID())
      request.current = data
    }
    dispatch(request.current)
  }

  return { action, result, pending: pending || result.status === 'saved' }
}

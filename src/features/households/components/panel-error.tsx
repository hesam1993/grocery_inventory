'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'

export function PanelError({ label }: { label: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <p role="alert">
      Unable to load {label}.{' '}
      <button
        type="button"
        className="min-h-11 underline"
        disabled={pending}
        onClick={() => start(() => router.refresh())}
      >
        {pending ? 'Retrying…' : 'Retry'}
      </button>
    </p>
  )
}

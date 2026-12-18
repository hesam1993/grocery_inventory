'use client'

import { useActionState } from 'react'

import { redeemInvitation } from '../invitation-actions'

export function JoinHouseholdForm({ token }: { token: string }) {
  const [message, formAction, pending] = useActionState(redeemInvitation, '')

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        className="rounded-md bg-emerald-700 px-5 py-2 text-white disabled:opacity-50"
        disabled={pending}
      >
        {pending ? 'Joining…' : 'Join'}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  )
}

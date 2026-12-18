'use client'

import { useActionState } from 'react'

import { createHousehold } from '../actions'

export function CreateHouseholdForm() {
  const [message, formAction, pending] = useActionState(createHousehold, '')

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <label htmlFor="household-name">Household name</label>
      <input
        id="household-name"
        name="name"
        required
        maxLength={100}
        className="rounded-md border p-2"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-emerald-700 p-3 text-white disabled:opacity-50"
      >
        {pending ? 'Creating household…' : 'Create household'}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  )
}

'use client'

import { useActionState } from 'react'

import { renameHousehold } from '../actions'

export function RenameHouseholdForm({ id, name }: { id: number; name: string }) {
  const [state, formAction, pending] = useActionState(renameHousehold, {})

  return (
    <section aria-labelledby="household-settings" className="space-y-2">
      <h2 id="household-settings" className="font-semibold">Household settings</h2>
      <form action={formAction} className="flex flex-col gap-2">
        <input type="hidden" name="householdId" value={id} />
        <label htmlFor="rename-household">Household name</label>
        <input
          id="rename-household"
          name="name"
          required
          defaultValue={state.name ?? name}
          className="rounded-md border p-2"
        />
        <button type="submit" className="self-start underline" disabled={pending}>
          {pending ? 'Saving…' : 'Save household name'}
        </button>
        {state.message && <p role={state.error ? 'alert' : 'status'}>{state.message}</p>}
      </form>
    </section>
  )
}

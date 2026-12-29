'use client'

import { useActionState } from 'react'

import { logout, type AuthState } from '../actions'

const initialState: AuthState = { status: 'idle', message: '' }

export function LogoutButton() {
  const [state, formAction, pending] = useActionState(logout, initialState)

  return (
    <form action={formAction} data-signing-out={pending || undefined}>
      <button type="submit" disabled={pending}>
        {pending ? 'Signing out…' : 'Logout'}
      </button>
      {state.message && <p role="alert">{state.message}</p>}
    </form>
  )
}

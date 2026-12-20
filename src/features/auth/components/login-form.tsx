'use client'

import { useActionState } from 'react'

import { login, type AuthState } from '../actions'
import { shoppingListSignInTarget } from '../login-destination'

const initialState: AuthState = { status: 'idle', message: '' }

export function LoginForm({
  invitation,
  returnToShoppingList,
}: {
  invitation?: string
  returnToShoppingList?: boolean
}) {
  const [state, formAction, pending] = useActionState(login, initialState)

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {invitation && <input type="hidden" name="invitation" value={invitation} />}
      {returnToShoppingList && <input type="hidden" name="next" value={shoppingListSignInTarget} />}
      <label htmlFor="email">Email</label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        required
        className="rounded-md border p-2"
      />

      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        className="rounded-md border p-2"
      />

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-emerald-700 p-3 text-white disabled:opacity-50"
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>

      {state.message && (
        <p role="alert" className="text-red-600">
          {state.message}
        </p>
      )}
    </form>
  )
}

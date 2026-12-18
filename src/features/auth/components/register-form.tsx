'use client'

import Link from 'next/link'
import { useActionState } from 'react'

import { authPath } from '@/src/features/households/invitation-links'

import { register, type AuthState } from '../actions'

import { minimumPasswordLength } from '../password-policy'

const initialState: AuthState = {
    status: 'idle',
    message: '',
}

export function RegisterForm({ invitation }: { invitation?: string }) {
    const [state, formAction, pending] = useActionState(
        register,
        initialState,
    )

    return (
        <form action={formAction} className="flex flex-col gap-4">
            {invitation && <input type="hidden" name="invitation" value={invitation} />}
            <label htmlFor="name">Name</label>
            <input
                id="name"
                name="name"
                autoComplete="name"
                required
                maxLength={100}
                className="rounded-md border p-2"
            />

            <label htmlFor="email">Email</label>
            <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                className="rounded-md border p-2"
            />

            <label htmlFor="password">Password</label>
            <input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={minimumPasswordLength}
                required
                className="rounded-md border p-2"
            />

            <button
                type="submit"
                disabled={pending}
                className="rounded-md bg-emerald-600 p-3 text-white disabled:opacity-50"
            >
                {pending ? 'Creating account...' : 'Create account'}
            </button>

            {state.status === 'success' && (
                <Link href={authPath('/resend-confirmation', invitation)} className="underline">
                    Resend confirmation email
                </Link>
            )}
            {state.message && (
                <p
                    aria-live="polite"
                    className={
                        state.status === 'error'
                            ? 'text-red-600'
                            : 'text-emerald-600'
                    }
                >
                    {state.message}
                </p>
            )}
        </form>
    )
}

import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Suspense } from 'react'

import { isRecoveryToken, recoveryCookie } from '@/src/features/auth/account-recovery'

import { minimumPasswordLength } from '@/src/features/auth/password-policy'

export const metadata: Metadata = { referrer: 'strict-origin' }

export default function ResetPassword({ searchParams }: PageProps<'/reset-password'>) {
  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Reset password</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <ResetForm searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

async function ResetForm({ searchParams }: Pick<PageProps<'/reset-password'>, 'searchParams'>) {
  const { token, error } = await searchParams
  if (isRecoveryToken(token)) {
    return (
      <form method="post" action="/auth/recovery/continue">
        <input name="token" type="hidden" value={token} />
        <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-white">
          Continue to password reset
        </button>
      </form>
    )
  }

  const recovery = (await cookies()).get(recoveryCookie)?.value
  if (!isRecoveryToken(recovery) || error === 'link' || error === 'update') {
    return (
      <>
        <p role="alert">
          {error === 'update'
            ? 'We could not set that password.'
            : 'This password reset link is unavailable, expired, or already used.'}
        </p>
        <Link href="/forgot-password" className="underline">
          Request a new reset link
        </Link>
      </>
    )
  }

  return (
    <form method="post" action="/reset-password/update" className="grid gap-3">
      <label htmlFor="new-password">New password</label>
      <input
        id="new-password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={minimumPasswordLength}
        required
        className="rounded-md border p-2"
      />
      <label htmlFor="confirm-password">Confirm new password</label>
      <input
        id="confirm-password"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        minLength={minimumPasswordLength}
        required
        className="rounded-md border p-2"
      />
      {error === 'password' && (
        <p role="alert">
          Enter matching passwords with at least {minimumPasswordLength} characters.
        </p>
      )}
      <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-white">
        Change password
      </button>
    </form>
  )
}

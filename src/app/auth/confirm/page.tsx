import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

export const metadata: Metadata = { referrer: 'strict-origin' }

export default function ConfirmEmail({ searchParams }: PageProps<'/auth/confirm'>) {
  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Confirm your email</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <ConfirmationForm searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

// Mail previews can open this page more than once. Only the form consumes the link.
async function ConfirmationForm({ searchParams }: Pick<PageProps<'/auth/confirm'>, 'searchParams'>) {
  const { token_hash, type, redirect_to } = await searchParams
  if (typeof token_hash !== 'string' || !token_hash || (type !== 'email' && type !== 'signup')) {
    redirect('/auth/confirm/error')
  }

  return (
    <form method="post" action="/auth/confirm/continue" className="space-y-4">
      <input type="hidden" name="token_hash" value={token_hash} />
      {typeof redirect_to === 'string' && (
        <input type="hidden" name="redirect_to" value={redirect_to} />
      )}
      <p>Continue to confirm your email and sign in to My Pantry on this device.</p>
      <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-white">
        Confirm and sign in
      </button>
    </form>
  )
}

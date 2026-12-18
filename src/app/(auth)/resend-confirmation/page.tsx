import { Suspense } from 'react'

import { AccountEmailForm } from '@/src/features/auth/components/account-email-form'

export default function ResendConfirmation({ searchParams }: PageProps<'/resend-confirmation'>) {
  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Resend confirmation email</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <AccountEmailForm kind="confirmation" searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

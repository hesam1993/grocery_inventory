import { Suspense } from 'react'

import { AccountEmailForm } from '@/src/features/auth/components/account-email-form'

export default function ForgotPassword({ searchParams }: PageProps<'/forgot-password'>) {
  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Forgot password?</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <AccountEmailForm kind="recovery" searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

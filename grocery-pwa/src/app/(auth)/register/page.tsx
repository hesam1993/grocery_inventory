import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { RegisterForm } from '@/src/features/auth/components/register-form'
import { getVerifiedClaims } from '@/src/features/auth/session'

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Suspense fallback={<p>Loading…</p>}>
          <Registration />
        </Suspense>
      </div>
    </main>
  )
}

async function Registration() {
  if (await getVerifiedClaims()) {
    redirect('/')
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Create your account</h1>
      <RegisterForm />
      <p className="mt-4 text-sm">
        Already have an account?{' '}
        <Link href="/login" className="underline">
          Sign in
        </Link>
      </p>
    </>
  )
}

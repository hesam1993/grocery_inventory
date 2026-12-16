import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LoginForm } from '@/src/features/auth/components/login-form'
import { getVerifiedClaims } from '@/src/features/auth/session'

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Suspense fallback={<p>Loading…</p>}>
          <SignIn />
        </Suspense>
      </div>
    </main>
  )
}

async function SignIn() {
  if (await getVerifiedClaims()) {
    redirect('/')
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      <LoginForm />
      <p className="mt-4 text-sm">
        New here?{' '}
        <Link href="/register" className="underline">
          Create an account
        </Link>
      </p>
    </>
  )
}

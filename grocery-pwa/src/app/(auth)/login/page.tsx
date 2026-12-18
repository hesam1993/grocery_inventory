import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LoginForm } from '@/src/features/auth/components/login-form'
import { getVerifiedClaims } from '@/src/features/auth/session'
import { authPath, getInvitationToken, invitationPath } from '@/src/features/households/invitation-links'

export const metadata: Metadata = { referrer: 'no-referrer' }

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Suspense fallback={<p>Loading…</p>}>
          <SignIn searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  )
}

async function SignIn({ searchParams }: Pick<PageProps<'/login'>, 'searchParams'>) {
  const invitation = getInvitationToken((await searchParams).invitation)

  if (await getVerifiedClaims()) {
    redirect(invitation ? invitationPath(invitation) : '/')
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      <LoginForm invitation={invitation} />
      <p className="mt-4 text-sm">
        New here?{' '}
        <Link href={authPath('/register', invitation)} className="underline">
          Create an account
        </Link>
      </p>
    </>
  )
}

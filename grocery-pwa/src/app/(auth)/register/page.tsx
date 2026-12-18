import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { RegisterForm } from '@/src/features/auth/components/register-form'
import { getVerifiedClaims } from '@/src/features/auth/session'
import { authPath, getInvitationToken, invitationPath } from '@/src/features/households/invitation-links'

export const metadata: Metadata = { referrer: 'no-referrer' }

export default function RegisterPage({ searchParams }: PageProps<'/register'>) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Suspense fallback={<p>Loading…</p>}>
          <Registration searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  )
}

async function Registration({ searchParams }: Pick<PageProps<'/register'>, 'searchParams'>) {
  const invitation = getInvitationToken((await searchParams).invitation)

  if (await getVerifiedClaims()) {
    redirect(invitation ? invitationPath(invitation) : '/')
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Create your account</h1>
      <RegisterForm invitation={invitation} />
      <p className="mt-4 text-sm">
        Already have an account?{' '}
        <Link href={authPath('/login', invitation)} className="underline">
          Sign in
        </Link>
      </p>
    </>
  )
}

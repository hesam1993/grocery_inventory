import { GoogleSignIn } from '@/src/features/auth/components/google-sign-in'
import { googleEnabled } from '@/src/features/auth/google'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { isShoppingListSignInTarget, loginDestination } from '@/src/features/auth/login-destination'
import { RegisterForm } from '@/src/features/auth/components/register-form'
import { getVerifiedClaims } from '@/src/features/auth/session'
import { authPath, getInvitationToken } from '@/src/features/households/invitation-links'

export const metadata: Metadata = { referrer: 'same-origin' }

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
  const params = await searchParams
  const invitation = getInvitationToken(params.invitation)

  const shopping = isShoppingListSignInTarget(params.next)
  if (await getVerifiedClaims()) {
    redirect(loginDestination(invitation, params.next))
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Create your account</h1>
      {(await googleEnabled()) && (
        <GoogleSignIn
          page="register"
          invitation={invitation}
          shopping={shopping}
          error={params.google}
        />
      )}
      <RegisterForm invitation={invitation} />
      <p className="mt-4 text-sm">
        Already have an account?{' '}
        <Link
          href={
            shopping && !invitation ? '/login?next=shopping-list' : authPath('/login', invitation)
          }
          className="underline"
        >
          Sign in
        </Link>
      </p>
    </>
  )
}

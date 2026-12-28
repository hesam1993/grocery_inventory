import { GoogleSignIn } from '@/src/features/auth/components/google-sign-in'
import { googleEnabled } from '@/src/features/auth/google'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LoginForm } from '@/src/features/auth/components/login-form'
import { isShoppingListSignInTarget, loginDestination } from '@/src/features/auth/login-destination'
import { getVerifiedClaims } from '@/src/features/auth/session'
import { authPath, getInvitationToken } from '@/src/features/households/invitation-links'

export const metadata: Metadata = { referrer: 'same-origin' }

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
  const params = await searchParams
  const invitation = getInvitationToken(params.invitation)

  const shopping = isShoppingListSignInTarget(params.next)
  if (await getVerifiedClaims()) {
    redirect(loginDestination(invitation, params.next))
  }

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      {(await googleEnabled()) && (
        <GoogleSignIn
          page="login"
          invitation={invitation}
          shopping={shopping}
          error={params.google}
        />
      )}
      {params.passwordReset === '1' && (
        <p role="status" className="mb-4">
          Your password was changed. Sign in with your new password.
        </p>
      )}
      <LoginForm invitation={invitation} returnToShoppingList={shopping} />
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link href="/forgot-password" className="underline">
          Forgot password?
        </Link>
        <Link href={authPath('/resend-confirmation', invitation)} className="underline">
          Resend confirmation email
        </Link>
      </div>
      <p className="mt-4 text-sm">
        New here?{' '}
        <Link
          href={
            shopping && !invitation
              ? '/register?next=shopping-list'
              : authPath('/register', invitation)
          }
          className="underline"
        >
          Create an account
        </Link>
      </p>
    </>
  )
}

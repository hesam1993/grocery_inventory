import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { JoinHouseholdForm } from '@/src/features/households/components/join-household-form'
import { authPath, getInvitationToken } from '@/src/features/households/invitation-links'
import { createClient } from '@/src/lib/supabase/server'

export const metadata: Metadata = {
  title: 'Household invitation',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
}

export default function InvitationPage({ params }: PageProps<'/invitations/[token]'>) {
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Join a household</h1>
      <Suspense fallback={<p>Loading invitation…</p>}>
        <Invitation params={params} />
      </Suspense>
    </main>
  )
}

async function Invitation({ params }: { params: Promise<{ token: string }> }) {
  const token = getInvitationToken((await params).token)

  if (!token) {
    return <UnavailableInvitation />
  }

  if (!(await getVerifiedClaims())) {
    return (
      <>
        <p>Sign in or create an account to continue with this invitation.</p>
        <div className="flex gap-4">
          <Link className="underline" href={authPath('/login', token)}>Sign in</Link>
          <Link className="underline" href={authPath('/register', token)}>Create an account</Link>
        </div>
      </>
    )
  }

  const supabase = await createClient()
  const { data: available, error } = await supabase.rpc('household_invitation_is_available', {
    p_token: token,
  })

  if (error) {
    return <p role="alert">Unable to check this invitation. Reload the page to try again.</p>
  }

  if (!available) {
    return <UnavailableInvitation />
  }

  return <JoinHouseholdForm token={token} />
}

function UnavailableInvitation() {
  return <p>This invitation is unavailable. Ask a household owner for a new invitation.</p>
}

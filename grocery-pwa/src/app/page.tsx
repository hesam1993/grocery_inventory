import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LogoutButton } from '@/src/features/auth/components/logout-button'
import { getVerifiedClaims } from '@/src/features/auth/session'
import { CreateHouseholdForm } from '@/src/features/households/components/create-household-form'
import { createClient } from '@/src/lib/supabase/server'

export default function HomePage() {
  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <Suspense fallback={<p>Loading your dashboard…</p>}>
        <Dashboard />
      </Suspense>
    </main>
  )
}

async function Dashboard() {
  const claims = await getVerifiedClaims()

  if (!claims) {
    redirect('/login')
  }

  const supabase = await createClient()
  const { data: household, error } = await supabase
    .from('households')
    .select('name')
    .maybeSingle()

  if (error) {
    throw new Error('Unable to load your household', { cause: error })
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">
        {household ? household.name : 'Create a household'}
      </h1>
      <p>Welcome, {claims.email}</p>
      {!household && (
        <>
          <CreateHouseholdForm />
          <section aria-labelledby="join-household">
            <h2 id="join-household" className="font-semibold">
              Join a household
            </h2>
            <p className="text-sm">Joining by invitation is coming soon.</p>
          </section>
        </>
      )}
      <LogoutButton />
    </>
  )
}

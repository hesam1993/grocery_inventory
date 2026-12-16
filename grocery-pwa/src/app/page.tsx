import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LogoutButton } from '@/src/features/auth/components/logout-button'
import { getVerifiedClaims } from '@/src/features/auth/session'

export default function HomePage() {
  return (
    <main>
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

  return (
    <>
      <h1>Grocery PWA</h1>
      <p>Welcome, {claims.email}</p>
      <LogoutButton />
    </>
  )
}

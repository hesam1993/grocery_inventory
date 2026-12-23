import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LogoutButton } from '@/src/features/auth/components/logout-button'
import { getHouseholdAccess } from '@/src/features/households/access'
import { CreateHouseholdForm } from '@/src/features/households/components/create-household-form'
import { HouseholdInvitations } from '@/src/features/households/components/household-invitations'
import { MemberList } from '@/src/features/households/components/member-list'
import { RenameHouseholdForm } from '@/src/features/households/components/rename-household-form'
import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { ReminderSettings } from '@/src/features/reminders/reminder-settings'
import { createClient } from '@/src/lib/supabase/server'

export default function HomePage() {
  return (
    <Suspense fallback={<p className="p-6">Loading your dashboard…</p>}>
      <VerifiedHousehold>
        <PantryPage section="dashboard">
          <Dashboard />
        </PantryPage>
      </VerifiedHousehold>
    </Suspense>
  )
}

async function Dashboard() {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') {
    redirect('/login')
  }
  if (access.status === 'unavailable') {
    return <p role="alert">Unable to load your household. Refresh to try again.</p>
  }

  const { claims, membership } = access
  const household = membership?.households
  const isOwner = membership?.role === 'owner'

  return (
    <>
      {household ? (
        <PantryHero title={household.name}>
          <Link href="/inventory">View inventory</Link>
        </PantryHero>
      ) : (
        <h1 className="text-2xl font-semibold">Create a household</h1>
      )}
      <p>Welcome, {claims.email}</p>
      {!household && (
        <>
          <CreateHouseholdForm />
          <section aria-labelledby="join-household">
            <h2 id="join-household" className="font-semibold">
              Join a household
            </h2>
            <p className="text-sm">Open the invitation link shared by a household owner.</p>
          </section>
        </>
      )}
      {household && membership && (
        <>
          <ReminderSettings membershipId={membership.id} isOwner={isOwner} />
          <MemberList householdId={household.id} canManage={isOwner} />
        </>
      )}
      {household && isOwner && (
        <>
          <RenameHouseholdForm id={household.id} name={household.name} />
          <OwnerInvitations />
        </>
      )}
      <LogoutButton />
    </>
  )
}

async function OwnerInvitations() {
  const supabase = await createClient()
  const { data: invitations, error } = await supabase
    .from('household_invitations')
    .select('id, expires_at')
    .order('expires_at', { ascending: false })

  if (error) {
    return <p role="alert">Unable to load invitations. Reload the page to try again.</p>
  }

  return <HouseholdInvitations invitations={invitations} />
}

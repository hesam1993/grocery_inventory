import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { LogoutButton } from '@/src/features/auth/components/logout-button'
import { getHouseholdAccess } from '@/src/features/households/access'
import { CreateHouseholdForm } from '@/src/features/households/components/create-household-form'
import { HouseholdInvitations } from '@/src/features/households/components/household-invitations'
import { HouseholdMembers } from '@/src/features/households/components/household-members'
import { RenameHouseholdForm } from '@/src/features/households/components/rename-household-form'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { ReminderSettings } from '@/src/features/reminders/reminder-settings'
import { createClient } from '@/src/lib/supabase/server'
import type { Database } from '@/src/types/database.types'

export default function HomePage() {
  return (
    <Suspense fallback={<p className="p-6">Loading your dashboard…</p>}>
      <VerifiedHousehold>
        <main className="mx-auto max-w-lg space-y-4 p-6">
          <Dashboard />
        </main>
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
            <p className="text-sm">Open the invitation link shared by a household owner.</p>
          </section>
        </>
      )}
      {household && membership && (
        <>
          <nav className="flex flex-wrap gap-4" aria-label="Household">
            <Link href="/inventory" className="underline">Inventory</Link>
            <ShoppingListLink householdId={household.id} />
          </nav>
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

async function ShoppingListLink({ householdId }: { householdId: number }) {
  const supabase = await createClient()
  const { count, error } = await supabase
    .from('shopping_list')
    .select('id', { count: 'exact', head: true })
    .eq('house_id', householdId)

  return (
    <Link href="/shopping-list" className="underline">
      {error || count === null ? 'Shopping list' : `Shopping list (${count})`}
    </Link>
  )
}

async function MemberList({ householdId, canManage }: { householdId: number; canManage: boolean }) {
  const supabase = await createClient()
  const members: Database['public']['Functions']['list_household_members']['Returns'] = []
  const pageSize = 1000

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .rpc('list_household_members', { p_household_id: householdId })
      .order('name')
      .order('membership_id')
      .range(offset, offset + pageSize - 1)

    if (error) {
      return <p role="alert">Unable to load household members. Reload the page to try again.</p>
    }

    members.push(...data)

    if (data.length < pageSize) {
      break
    }
  }

  return <HouseholdMembers members={members} canManage={canManage} />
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

import { redirect } from 'next/navigation'

import { getHouseholdAccess } from './access'

export async function requireMembership() {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') {
    redirect('/login')
  }
  if (access.status === 'unavailable') {
    return null
  }
  const { membership, supabase, claims } = access
  if (!membership) {
    redirect('/')
  }

  return {
    supabase,
    householdId: membership.house_id,
    householdName: membership.households?.name,
    actorId: claims.sub,
  }
}

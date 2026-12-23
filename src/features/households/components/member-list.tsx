import { cache } from 'react'

import { createClient } from '@/src/lib/supabase/server'
import type { Database } from '@/src/types/database.types'
import { HouseholdMembers } from './household-members'

const loadMembers = cache(async (householdId: number) => {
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
      return null
    }

    members.push(...data)

    if (data.length < pageSize) {
      break
    }
  }

  return members
})

export async function MemberList({
  householdId,
  canManage,
}: {
  householdId: number
  canManage?: boolean
}) {
  const members = await loadMembers(householdId)
  if (!members)
    return <p role="alert">Unable to load household members. Reload the page to try again.</p>
  if (canManage === undefined) {
    return (
      <ul aria-label="Household members">
        {members.map(({ membership_id, name, role, is_self }) => (
          <li key={membership_id}>
            {name}
            {is_self && ' (you)'} · {role === 'owner' ? 'Owner' : 'Member'}
          </li>
        ))}
      </ul>
    )
  }
  return <HouseholdMembers members={members} canManage={canManage} />
}

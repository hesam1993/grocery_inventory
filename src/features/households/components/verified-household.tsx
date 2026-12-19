import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'

import { getHouseholdAccess } from '@/src/features/households/access'

import { HouseholdView } from './household-view'

export async function VerifiedHousehold({ children }: { children: ReactNode }) {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') redirect('/login')

  const scope = access.status === 'verified' ? access.scope : null
  return (
    <HouseholdView scope={scope} version={crypto.randomUUID()}>
      {scope !== null && children}
    </HouseholdView>
  )
}

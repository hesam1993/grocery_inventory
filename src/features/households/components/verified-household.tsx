import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'

import { getHouseholdAccess } from '@/src/features/households/access'

import { HouseholdView } from './household-view'
import { PantryHeader, type PantrySection } from './pantry-header'
import styles from './pantry.module.css'

export async function VerifiedHousehold({
  section,
  children,
  loginPath = '/login',
}: {
  section: PantrySection
  children: ReactNode
  loginPath?: string
}) {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') redirect(loginPath)

  const scope = access.status === 'verified' ? access.scope : null
  return (
    <HouseholdView scope={scope} version={crypto.randomUUID()}>
      {scope !== null && (
        <div className={styles.pantry}>
          <PantryHeader section={section} />
          {children}
        </div>
      )}
    </HouseholdView>
  )
}

import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'

import { getHouseholdAccess } from '@/src/features/households/access'

import { HouseholdView } from './household-view'
import styles from './pantry.module.css'

export async function VerifiedHousehold({
  children,
  loginPath = '/login',
}: {
  children: ReactNode
  loginPath?: string
}) {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') redirect(loginPath)

  const scope = access.status === 'verified' ? access.scope : null
  return (
    <HouseholdView loginPath={loginPath} scope={scope} version={crypto.randomUUID()}>
      {scope !== null && <div className={styles.pantry}>{children}</div>}
    </HouseholdView>
  )
}

import { redirect } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'

import { getHouseholdAccess } from '@/src/features/households/access'
import { HouseholdView } from '@/src/features/households/components/household-view'

export default function HouseholdLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="p-6">Checking household access…</p>}>
      <VerifiedHousehold>{children}</VerifiedHousehold>
    </Suspense>
  )
}

async function VerifiedHousehold({ children }: { children: ReactNode }) {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') redirect('/login')

  const scope = access.status === 'verified' ? access.scope : null
  return (
    <HouseholdView scope={scope} version={crypto.randomUUID()}>
      {scope !== null && children}
    </HouseholdView>
  )
}

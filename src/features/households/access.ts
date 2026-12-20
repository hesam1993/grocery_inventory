import 'server-only'

import { cache } from 'react'

import { checkSession, isRejectedSession } from '@/src/features/auth/session'

export const getHouseholdAccess = cache(async () => {
  const session = await checkSession()
  if (session.status !== 'verified') return session

  const { data: membership, error } = await session.supabase
    .from('members')
    .select('id, house_id, role, households(id, name)')
    .eq('user_id', session.claims.sub)
    .maybeSingle()

  if (isRejectedSession(error)) {
    return { status: 'signed-out' } as const
  }
  if (error) return { status: 'unavailable' } as const

  return {
    ...session,
    membership,
    scope: `${session.claims.sub}:${membership?.id ?? ''}`,
  }
})

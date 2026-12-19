import { redirect } from 'next/navigation'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

export async function requireMembership() {
  const claims = await getVerifiedClaims()

  if (!claims) {
    redirect('/login')
  }

  const supabase = await createClient()
  const { data: membership, error } = await supabase
    .from('members')
    .select('house_id')
    .eq('user_id', claims.sub)
    .maybeSingle()

  if (error) {
    return null
  }
  if (!membership) {
    redirect('/')
  }

  return { supabase, householdId: membership.house_id, actorId: claims.sub }
}

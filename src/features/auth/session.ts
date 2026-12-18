import 'server-only'

import { io } from 'next/cache'

import { createClient } from '@/src/lib/supabase/server'

export async function getVerifiedClaims() {
  await io()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()

  if (error || !data?.claims?.sub) return null

  const { data: active } = await supabase.rpc('household_session_is_valid')
  return active ? data.claims : null
}

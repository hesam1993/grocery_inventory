import 'server-only'

import { io } from 'next/cache'

import { createClient } from '@/src/lib/supabase/server'

export async function getVerifiedClaims() {
  await io()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()

  return !error && data?.claims?.sub ? data.claims : null
}

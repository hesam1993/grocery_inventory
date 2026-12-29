import 'server-only'

import { isAuthSessionMissingError, type PostgrestError } from '@supabase/supabase-js'
import { io } from 'next/cache'

import { createClient } from '@/src/lib/supabase/server'

export function isRejectedSession(error: PostgrestError | null) {
  return (
    error?.code === 'PGRST301' ||
    (error?.code === '42501' && error.message === 'A current sign-in is required')
  )
}

async function checkClaims() {
  await io()
  const supabase = await createClient()
  const start = process.env.PROFILE_NAVIGATION === '1' ? performance.now() : undefined
  const { data, error } = await supabase.auth.getClaims()
  if (start !== undefined) performance.measure('claims', { start })

  if (error) {
    if (
      isAuthSessionMissingError(error) ||
      error.name === 'AuthInvalidJwtError' ||
      error.status === 401 ||
      error.status === 403 ||
      error.code === 'refresh_token_not_found' ||
      error.code === 'refresh_token_already_used'
    ) {
      return { status: 'signed-out' } as const
    }
    return { status: 'unavailable' } as const
  }
  if (!data?.claims?.sub) return { status: 'signed-out' } as const

  return { status: 'verified', claims: data.claims, supabase } as const
}

// Only for writes guarded by PostgREST's enforce_household_session hook.
export async function matchesProductActor(actorId: FormDataEntryValue | null) {
  const session = await checkClaims()
  return session.status === 'verified' && session.claims.sub === actorId
}

export async function checkSession() {
  const session = await checkClaims()
  if (session.status !== 'verified') return session
  const { supabase } = session
  const { data: active, error: validationError } = await supabase.rpc('household_session_is_valid')
  if (isRejectedSession(validationError)) {
    return { status: 'signed-out' } as const
  }
  if (validationError) return { status: 'unavailable' } as const
  if (!active) return { status: 'signed-out' } as const

  return session
}

export async function getVerifiedClaims() {
  const session = await checkSession()
  return session.status === 'verified' ? session.claims : null
}

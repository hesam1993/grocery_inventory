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

export async function checkSession() {
  await io()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()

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

  const { data: active, error: validationError } = await supabase.rpc('household_session_is_valid')
  if (isRejectedSession(validationError)) {
    return { status: 'signed-out' } as const
  }
  if (validationError) return { status: 'unavailable' } as const
  if (!active) return { status: 'signed-out' } as const

  return { status: 'verified', claims: data.claims, supabase } as const
}

export async function getVerifiedClaims() {
  const session = await checkSession()
  return session.status === 'verified' ? session.claims : null
}

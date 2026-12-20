import type { NextRequest } from 'next/server'

import { authRedirect } from '@/src/features/auth/account-recovery'
import {
  invitationDestination,
  invitationFromConfirmation,
} from '@/src/features/households/invitation-links'
import { createAuthAdmin, createAuthClient } from '@/src/lib/supabase/auth-only'
import { createClient } from '@/src/lib/supabase/server'

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash')
  const type = request.nextUrl.searchParams.get('type')
  const failed = () => authRedirect('/auth/confirm/error')
  if (!tokenHash || (type !== 'email' && type !== 'signup')) return failed()

  try {
    const admin = createAuthAdmin()
    const { auth } = createAuthClient()
    // The legacy email template uses "email" in its URL. Only a signup OTP
    // may become an app session, even when opening an old confirmation link.
    const { data, error } = await auth.verifyOtp({ token_hash: tokenHash, type: 'signup' })
    if (error || !data.session || !data.user) return failed()

    const { data: verified } = await auth.getClaims(data.session.access_token)
    const sessionId = verified?.claims.session_id
    if (typeof sessionId !== 'string') return failed()

    const { error: approvalError } = await admin.rpc('approve_signup_session', {
      p_session_id: sessionId,
      p_user_id: data.user.id,
    })
    if (approvalError) return failed()

    const supabase = await createClient()
    const { error: sessionError } = await supabase.auth.setSession(data.session)
    if (sessionError) return failed()
  } catch {
    return failed()
  }

  const invitation = invitationFromConfirmation(request.nextUrl.searchParams.get('redirect_to'))
  return authRedirect(invitationDestination(invitation))
}

import { cookies } from 'next/headers'

import {
  authRedirect,
  hashRecoveryToken,
  isRecoveryToken,
  isSameOrigin,
  recoveryCookie,
  recoveryCookiePath,
} from '@/src/features/auth/account-recovery'
import { passwordSchema } from '@/src/features/auth/schemas'
import { createAuthAdmin, createAuthClient } from '@/src/lib/supabase/auth-only'
import { createClient } from '@/src/lib/supabase/server'

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  const cookieStore = await cookies()
  const token = cookieStore.get(recoveryCookie)?.value
  if (!isRecoveryToken(token)) return authRedirect('/reset-password?error=link')

  const form = await request.formData()
  const password = passwordSchema.safeParse(form.get('password'))
  if (!password.success || password.data !== form.get('confirmPassword')) {
    return authRedirect('/reset-password?error=password')
  }

  cookieStore.set(recoveryCookie, '', { path: recoveryCookiePath, maxAge: 0 })
  const admin = createAuthAdmin()
  const { data: account, error: consumeError } = await admin
    .rpc('consume_password_reset', { p_token_hash: hashRecoveryToken(token) })
    .maybeSingle()
  if (consumeError || !account) return authRedirect('/reset-password?error=link')

  // Only the server exchanges a native Auth token. The emailed token works
  // solely on this password endpoint and cannot mint a Supabase session.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email: account.email,
  })
  if (linkError || link.user.id !== account.user_id) {
    return authRedirect('/reset-password?error=update')
  }

  const { auth } = createAuthClient()
  const { error: sessionError } = await auth.verifyOtp({
    type: 'recovery',
    token_hash: link.properties.hashed_token,
  })
  if (sessionError) return authRedirect('/reset-password?error=update')

  const { error } = await auth.updateUser({ password: password.data })
  await auth.signOut({ scope: 'local' })
  if (error) return authRedirect('/reset-password?error=update')

  const browser = await createClient()
  await browser.auth.signOut({ scope: 'local' })
  return authRedirect('/login?passwordReset=1')
}

import { cookies } from 'next/headers'

import {
  authRedirect,
  isRecoveryToken,
  isSameOrigin,
  recoveryCookie,
  recoveryCookiePath,
} from '@/src/features/auth/account-recovery'
import { passwordSchema } from '@/src/features/auth/schemas'
import { createAuthClient } from '@/src/lib/supabase/auth-only'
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

  // Keep the Auth recovery session in server memory. It never becomes an app cookie.
  cookieStore.set(recoveryCookie, '', { path: recoveryCookiePath, maxAge: 0 })
  const { auth } = createAuthClient()
  const { error: linkError } = await auth.verifyOtp({ type: 'recovery', token_hash: token })
  if (linkError) return authRedirect('/reset-password?error=link')

  const { error } = await auth.updateUser({ password: password.data })
  await auth.signOut({ scope: 'local' })
  if (error) return authRedirect('/reset-password?error=update')

  const browser = await createClient()
  await browser.auth.signOut({ scope: 'local' })
  return authRedirect('/login?passwordReset=1')
}

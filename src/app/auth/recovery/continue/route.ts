import { cookies } from 'next/headers'

import {
  authRedirect,
  isRecoveryToken,
  isSameOrigin,
  recoveryCookie,
  recoveryCookiePath,
} from '@/src/features/auth/account-recovery'

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  const token = (await request.formData()).get('token')
  if (!isRecoveryToken(token)) return authRedirect('/reset-password?error=link')

  const cookieStore = await cookies()
  cookieStore.set(recoveryCookie, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: new URL(request.headers.get('origin') ?? request.url).protocol === 'https:',
    maxAge: 3600,
    path: recoveryCookiePath,
  })
  return authRedirect('/reset-password')
}

import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

import {
  accountEmailPaths,
  authRedirect,
  hashRecoveryToken,
  isSameOrigin,
} from '@/src/features/auth/account-recovery'
import { emailSchema } from '@/src/features/auth/schemas'
import { getInvitationToken, invitationPath } from '@/src/features/households/invitation-links'
import { createAuthAdmin, createAuthClient } from '@/src/lib/supabase/auth-only'

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })
  const form = await request.formData()
  const kind = form.get('kind')
  if (kind !== 'confirmation' && kind !== 'recovery') {
    return new Response(null, { status: 400 })
  }

  const destination = accountEmailPaths[kind]
  const invitation =
    kind === 'confirmation' ? getInvitationToken(form.get('invitation')) : undefined
  const inviteQuery = invitation ? `&invitation=${invitation}` : ''
  const email = emailSchema.safeParse(form.get('email'))
  if (!email.success) return authRedirect(`${destination}?error=address${inviteQuery}`)

  const address = email.data.toLowerCase()
  const origin = request.headers.get('origin') ?? request.url
  const emailRedirectTo = invitation ? new URL(invitationPath(invitation), origin).href : undefined
  const recoveryToken = kind === 'recovery' ? randomBytes(32).toString('hex') : undefined

  // Await delivery acceptance while keeping account eligibility out of response timing.
  const responseDelay = delay(1500)
  const deadline = AbortSignal.timeout(1500)
  const boundedFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: deadline })

  try {
    const { data: allowed, error } = await createAuthAdmin(boundedFetch).rpc(
      'allow_account_email',
      {
        p_email: address,
        p_kind: kind,
        p_reset_hash: recoveryToken ? hashRecoveryToken(recoveryToken) : undefined,
      },
    )
    if (error) console.error('Could not check the account email request.')
    if (allowed) {
      const { auth } = createAuthClient(boundedFetch)
      const { error: sendError } = recoveryToken
        ? await auth.resetPasswordForEmail(address, {
            redirectTo: new URL(`/reset-password?token=${recoveryToken}`, origin).href,
          })
        : await auth.resend({ type: 'signup', email: address, options: { emailRedirectTo } })
      if (sendError) console.error('Supabase could not send an account email.')
    }
  } catch {
    console.error('Could not complete the account email request.')
  }

  await responseDelay

  return authRedirect(`${destination}?sent=1${inviteQuery}`)
}

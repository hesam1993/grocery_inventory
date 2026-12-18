import { after } from 'next/server'

import { accountEmailPaths, authRedirect, isSameOrigin } from '@/src/features/auth/account-recovery'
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

  after(async () => {
    try {
      const { data: allowed, error } = await createAuthAdmin().rpc('allow_account_email', {
        p_email: address,
        p_kind: kind,
      })
      if (error) {
        console.error('Could not check the account email request.')
      }
      if (!allowed) return

      const { auth } = createAuthClient()
      const { error: sendError } =
        kind === 'confirmation'
          ? await auth.resend({ type: 'signup', email: address, options: { emailRedirectTo } })
          : await auth.resetPasswordForEmail(address)
      if (sendError) console.error('Supabase could not send an account email.')
    } catch {
      console.error('Could not complete the account email request.')
    }
  })

  return authRedirect(`${destination}?sent=1${inviteQuery}`)
}

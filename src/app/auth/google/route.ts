import { cookies } from 'next/headers'
import { authRedirect, isSameOrigin } from '@/src/features/auth/account-recovery'
import { googleEnabled, googleOrigin } from '@/src/features/auth/google'
import { isShoppingListSignInTarget, loginDestination } from '@/src/features/auth/login-destination'
import { getInvitationToken } from '@/src/features/households/invitation-links'
import { createClient } from '@/src/lib/supabase/server'

const path = '/auth/google'
const cookieName = 'google-return'

function context(input: FormData | URLSearchParams) {
  const page = input.get('page') === 'register' ? 'register' : 'login'
  const invitation = getInvitationToken(input.get('invitation'))
  const next = isShoppingListSignInTarget(input.get('next')) ? 'shopping-list' : undefined
  const params = new URLSearchParams()
  if (invitation) params.set('invitation', invitation)
  else if (next) params.set('next', next)
  return {
    state: new URLSearchParams([['page', page], ...params]).toString(),
    destination: loginDestination(invitation, next),
    retry(reason?: 'failed' | 'closed') {
      if (reason) params.set('google', reason)
      // Explicitly clear any OAuth error fragment inherited across redirects.
      return authRedirect('/' + page + (params.size ? '?' + params : '') + '#')
    },
  }
}

export async function POST(request: Request) {
  const origin = googleOrigin()
  if (
    !isSameOrigin(request) ||
    !request.headers.get('origin') ||
    (origin && request.headers.get('origin') !== origin)
  ) {
    return new Response(null, { status: 403 })
  }
  const attempt = context(await request.formData())
  if (!origin || !(await googleEnabled())) return attempt.retry('failed')
  const { auth } = await createClient()
  const { data, error } = await auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: origin + path,
      scopes: 'openid email profile',
      queryParams: { prompt: 'select_account' },
      skipBrowserRedirect: true,
    },
  })
  if (error) return attempt.retry('failed')
  const store = await cookies()
  store.set(cookieName, attempt.state, {
    path,
    maxAge: 600,
    sameSite: 'lax',
    httpOnly: true,
    secure: origin.startsWith('https:'),
  })
  return authRedirect(data.url)
}

export async function GET(request: Request) {
  const store = await cookies()
  const state = store.get(cookieName)?.value
  store.set(cookieName, '', { path, maxAge: 0 })
  const attempt = context(new URLSearchParams(state))
  if (!state || !googleOrigin()) return attempt.retry('failed')
  const params = new URL(request.url).searchParams
  const reason = params.get('error_code') || params.get('error')
  if (
    reason === 'signup_disabled' ||
    params.get('error_description') === 'Registration is currently closed.'
  )
    return attempt.retry('closed')
  if (reason === 'access_denied') return attempt.retry()
  const code = params.get('code')
  if (reason || !code || params.getAll('code').length !== 1) return attempt.retry('failed')
  const { auth } = await createClient()
  const { error } = await auth.exchangeCodeForSession(code)
  if (error) {
    console.warn('Google sign-in exchange failed.')
    return attempt.retry(error.code === 'signup_disabled' ? 'closed' : 'failed')
  }
  return authRedirect(attempt.destination)
}

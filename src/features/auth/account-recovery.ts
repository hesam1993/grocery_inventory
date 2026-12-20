import 'server-only'

import { createHash } from 'node:crypto'

export const recoveryCookie = 'password-recovery'
export const recoveryCookiePath = '/reset-password'

export const accountEmailPaths = {
  confirmation: '/resend-confirmation',
  recovery: '/forgot-password',
} as const

export function isRecoveryToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

export function hashRecoveryToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function authRedirect(location: string) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (origin === null) return true
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  return URL.parse(origin)?.host === host
}

const invitationPrefix = '/invitations/'

export const unavailableInvitationMessage =
  'This invitation is unavailable. Ask a household owner for a new invitation.'

export function getInvitationToken(value: unknown) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
    ? value
    : undefined
}

export function invitationPath(token: string) {
  return invitationPrefix + token
}

export function invitationDestination(token?: string) {
  return token ? invitationPath(token) : '/'
}

export function authPath(path: '/login' | '/register' | '/resend-confirmation', token?: string) {
  return token ? `${path}?invitation=${token}` : path
}

export function invitationFromConfirmation(redirectTo: string | null) {
  const path = redirectTo ? URL.parse(redirectTo)?.pathname : undefined

  if (path?.startsWith(invitationPrefix)) {
    return getInvitationToken(path.slice(invitationPrefix.length))
  }
}

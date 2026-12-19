import { invitationDestination } from '@/src/features/households/invitation-links'

export function loginDestination(invitation: string | undefined, next: unknown) {
  return !invitation && next === 'shopping-list'
    ? '/shopping-list'
    : invitationDestination(invitation)
}

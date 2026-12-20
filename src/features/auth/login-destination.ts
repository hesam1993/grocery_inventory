import { invitationDestination } from '@/src/features/households/invitation-links'

export const shoppingListSignInTarget = 'shopping-list'
export const shoppingListSignInPath = `/login?next=${shoppingListSignInTarget}`

export function isShoppingListSignInTarget(next: unknown) {
  return next === shoppingListSignInTarget
}

export function loginDestination(invitation: string | undefined, next: unknown) {
  return !invitation && isShoppingListSignInTarget(next)
    ? '/shopping-list'
    : invitationDestination(invitation)
}

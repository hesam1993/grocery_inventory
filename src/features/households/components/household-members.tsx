'use client'

import { useActionState } from 'react'

import type { Database } from '@/src/types/database.types'

import { changeMembership } from '../actions'

export type Member = Database['public']['Functions']['list_household_members']['Returns'][number]

export function MemberLabel({ name, role, is_self }: Pick<Member, 'name' | 'role' | 'is_self'>) {
  return (
    <p>
      <span className="font-medium">{name}</span>
      {is_self && ' (you)'}
      {' · '}
      <span>{role === 'owner' ? 'Owner' : 'Member'}</span>
    </p>
  )
}

export function HouseholdMembers({
  members,
  canManage,
  onRemove,
}: {
  members: Member[]
  canManage: boolean
  onRemove: (member: Pick<Member, 'membership_id' | 'name'>) => void
}) {
  const [state, formAction, pending] = useActionState(changeMembership, {})
  const canStepDown = members.some((member) => !member.is_self && member.role === 'owner')

  return (
    <section aria-labelledby="household-members" className="space-y-3">
      <h2 id="household-members" className="font-semibold">
        Household members
      </h2>
      {state.message && <p role={state.error ? 'alert' : 'status'}>{state.message}</p>}
      <ul className="space-y-3">
        {members.map(({ membership_id, name, role, is_self }) => (
          <li key={membership_id} className="space-y-1">
            <MemberLabel name={name} role={role} is_self={is_self} />
            {is_self && (role !== 'owner' || canStepDown) && (
              <form action={formAction} className="flex flex-wrap gap-3">
                <input type="hidden" name="membershipId" value={membership_id} />
                {role === 'owner' && (
                  <button
                    type="submit"
                    name="change"
                    value="step_down"
                    className="underline"
                    disabled={pending}
                  >
                    Step down
                  </button>
                )}
                <button
                  type="submit"
                  name="change"
                  value="leave"
                  className="underline"
                  disabled={pending}
                >
                  Leave household
                </button>
              </form>
            )}
            {is_self && role === 'owner' && !canStepDown && (
              <p className="text-sm">
                Promote another member to Owner before stepping down or leaving.
              </p>
            )}
            {canManage && !is_self && role === 'member' && (
              <form action={formAction} className="flex flex-wrap gap-3">
                <input type="hidden" name="membershipId" value={membership_id} />
                <button
                  type="submit"
                  name="change"
                  value="promote"
                  className="underline"
                  disabled={pending}
                >
                  Promote to owner
                </button>
                <button
                  type="button"
                  data-section={`remove-${membership_id}`}
                  onClick={() => onRemove({ membership_id, name })}
                  className="underline text-red-800"
                  disabled={pending}
                >
                  Remove
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

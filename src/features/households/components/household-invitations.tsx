'use client'

import { useActionState } from 'react'

import { createInvitation, revokeInvitation } from '../invitation-actions'
import { invitationPath } from '../invitation-links'

type Invitation = { id: string; expires_at: string }

const expiryFormat = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export function HouseholdInvitations({ invitations }: { invitations: Invitation[] }) {
  const [created, createAction, creating] = useActionState(createInvitation, {})
  const [notice, revokeAction, revoking] = useActionState(revokeInvitation, '')
  const newInvitation = created.invitation

  return (
    <section aria-labelledby="invitations" className="space-y-3">
      <h2 id="invitations" className="font-semibold">Household invitations</h2>
      <form action={createAction}>
        <button type="submit" className="underline" disabled={creating}>
          {creating ? 'Creating invitation…' : 'Create invitation'}
        </button>
      </form>
      {created.message && <p role="alert">{created.message}</p>}
      {newInvitation && invitations.some(({ id }) => id === newInvitation.id) && (
        <p>
          <a className="underline" href={invitationPath(newInvitation.token)} referrerPolicy="no-referrer">
            Invitation link
          </a>
          {' · '}{newInvitation.id.slice(0, 8)}
          {' · Copy this one-use link before leaving this page.'}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {invitations.length > 0 && (
        <form action={revokeAction}>
          <ul className="space-y-2" aria-label="Active invitations">
            {invitations.map(({ id, expires_at }) => (
              <li key={id} className="flex items-center justify-between flex-wrap gap-2">
                <span>
                  {id.slice(0, 8)} · Expires{' '}
                  <time dateTime={expires_at}>{expiryFormat.format(new Date(expires_at))} UTC</time>
                </span>
                <button type="submit" name="id" value={id} className="underline" disabled={revoking}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        </form>
      )}
    </section>
  )
}

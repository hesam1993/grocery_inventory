import Link from 'next/link'

import { authPath, getInvitationToken } from '@/src/features/households/invitation-links'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export async function AccountEmailForm({
  kind,
  searchParams,
}: {
  kind: 'confirmation' | 'recovery'
  searchParams: SearchParams
}) {
  const { sent, error, invitation: invitationParam } = await searchParams
  const invitation = getInvitationToken(invitationParam)
  return (
    <>
      {sent === '1' ? (
        <p role="status">
          If this address can receive the requested email, it will arrive shortly.
        </p>
      ) : (
        <form action="/auth/account-email" method="post" className="grid gap-3">
          <input type="hidden" name="kind" value={kind} />
          {invitation && <input type="hidden" name="invitation" value={invitation} />}
          <label htmlFor="account-email">Email address</label>
          <input
            id="account-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="rounded-md border p-2"
          />
          {error === 'address' && <p role="alert">Enter a valid email address.</p>}
          <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-white">
            {kind === 'confirmation' ? 'Send confirmation email' : 'Send password reset link'}
          </button>
        </form>
      )}
      <Link href={authPath('/login', invitation)} className="underline">
        Back to sign-in
      </Link>
    </>
  )
}

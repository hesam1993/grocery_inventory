'use client'

import { useActionState, useEffect, useRef } from 'react'

import { saveReminderConsent, saveReminderTimeZone } from './actions'

export function TimeZoneForm({
  membershipId,
  timeZone,
}: {
  membershipId: number
  timeZone: string | null
}) {
  const [message, action, pending] = useActionState(saveReminderTimeZone, '')
  const zone = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!timeZone && zone.current && !zone.current.value) {
      const suggested = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      zone.current.defaultValue = suggested
      zone.current.value = suggested
    }
  }, [timeZone])

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="membershipId" value={membershipId} />
      <div className="flex flex-col gap-1">
        <label htmlFor="reminder-time-zone">Household time zone</label>
        <input
          ref={zone}
          id="reminder-time-zone"
          name="timeZone"
          required
          defaultValue={timeZone ?? ''}
          placeholder="Europe/Rome"
          className="rounded-md border p-2"
        />
      </div>
      <button type="submit" className="underline disabled:opacity-50" disabled={pending}>
        {timeZone ? 'Save time zone' : 'Confirm time zone'}
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  )
}

export function ReminderConsentForm({
  membershipId,
  subscribed,
  available,
}: {
  membershipId: number
  subscribed: boolean
  available: boolean
}) {
  const [message, action, pending] = useActionState(saveReminderConsent, '')
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="membershipId" value={membershipId} />
      <input type="hidden" name="enabled" value={subscribed ? 'no' : 'yes'} />
      <button
        type="submit"
        className="underline disabled:opacity-50"
        disabled={pending || (!subscribed && !available)}
      >
        {subscribed ? 'Turn off email reminders' : 'Turn on email reminders'}
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  )
}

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
  asSwitch = false,
}: {
  membershipId: number
  subscribed: boolean
  available: boolean
  asSwitch?: boolean
}) {
  const [message, action, pending] = useActionState(saveReminderConsent, '')
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="membershipId" value={membershipId} />
      <input type="hidden" name="enabled" value={subscribed ? 'no' : 'yes'} />
      <button
        type="submit"
        role={asSwitch ? 'switch' : undefined}
        aria-checked={asSwitch ? subscribed : undefined}
        aria-label={asSwitch ? 'Email reminders' : undefined}
        aria-describedby={asSwitch ? 'reminder-summary' : undefined}
        className="underline disabled:opacity-50"
        disabled={pending || (!subscribed && !available)}
      >
        {asSwitch ? <span aria-hidden /> : subscribed ? 'Turn off email reminders' : 'Turn on email reminders'}
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  )
}

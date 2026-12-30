import { PanelError } from '@/src/features/households/components/panel-error'
import Link from 'next/link'
import { cache } from 'react'

import { createClient } from '@/src/lib/supabase/server'

import { ReminderConsentForm, TimeZoneForm } from './reminder-forms'

export async function ReminderSettings({
  membershipId,
  isOwner,
  timeZoneControl = 'inline',
}: {
  membershipId: number
  isOwner: boolean
  timeZoneControl?: 'inline' | 'link' | 'anchor'
}) {
  const settings = await loadSettings(membershipId)

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Low-stock email reminders</h2>
      {!settings ? (
        <PanelError label="reminder settings" />
      ) : (
        <>
          <p role="status">Reminders are {settings.subscribed ? 'on' : 'off'}.</p>
          {settings.time_zone ? (
            <p>
              With reminders on, you can get one email a day around 6 p.m. in {settings.time_zone}.
              It lists products by name, shows what’s running low and suggests how much to buy for
              out-of-stock items with a target. After the first email, we only send another when an
              item newly qualifies for your shopping list.
            </p>
          ) : (
            <>
              <p>A household owner needs to confirm the time zone before members can opt in.</p>
              {isOwner && timeZoneControl === 'link' && (
                <Link
                  className="inline-flex min-h-11 items-center underline"
                  href="/#reminder-time-zone"
                >
                  Set household time zone
                </Link>
              )}
              {isOwner && timeZoneControl === 'anchor' && (
                <a className="inline-flex min-h-11 items-center underline" href="#reminder-time-zone">
                  Set household time zone
                </a>
              )}
            </>
          )}
          {isOwner && timeZoneControl === 'inline' && (
            <TimeZoneForm
              key={settings.time_zone}
              membershipId={membershipId}
              timeZone={settings.time_zone}
            />
          )}
          {settings.verified_email ? (
            <p>Reminder email address is {settings.verified_email}.</p>
          ) : (
            <p>Verify your email address to turn on reminders.</p>
          )}
          <ReminderConsentForm
            membershipId={membershipId}
            subscribed={settings.subscribed}
            available={settings.available}
          />
        </>
      )}
    </section>
  )
}

export const loadSettings = cache(async (membershipId: number) => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .rpc('reminder_settings', { p_membership_id: membershipId })
    .maybeSingle()
  if (error || !data) return null
  return { ...data, available: Boolean(data.time_zone && data.verified_email) }
})

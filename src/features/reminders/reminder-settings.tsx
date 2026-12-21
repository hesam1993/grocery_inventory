import { createClient } from '@/src/lib/supabase/server'

import { ReminderConsentForm, TimeZoneForm } from './reminder-forms'

export async function ReminderSettings({
  membershipId,
  isOwner,
}: {
  membershipId: number
  isOwner: boolean
}) {
  const supabase = await createClient()
  const { data: settings, error } = await supabase
    .rpc('reminder_settings', { p_membership_id: membershipId })
    .maybeSingle()

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Low-stock email reminders</h2>
      {error || !settings ? (
        <p role="alert">Unable to load reminder settings.</p>
      ) : (
        <>
          <p>Reminders are {settings.subscribed ? 'on' : 'off'}.</p>
          {settings.time_zone ? (
            <p>
              Around 6 p.m. in {settings.time_zone}, you’ll get one email if a new item needs
              restocking. It lists all out-of-stock and low-stock products by name, with quantities
              and a link to your shopping list.
            </p>
          ) : (
            <p>A household owner needs to confirm the time zone before members can opt in.</p>
          )}
          {isOwner && (
            <TimeZoneForm
              key={settings.time_zone}
              membershipId={membershipId}
              timeZone={settings.time_zone}
            />
          )}
          {settings.verified_email && <p>Reminder email address is {settings.verified_email}.</p>}
          <ReminderConsentForm
            membershipId={membershipId}
            subscribed={settings.subscribed}
            available={Boolean(settings.time_zone && settings.verified_email)}
          />
        </>
      )}
    </section>
  )
}

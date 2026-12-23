import { ArrowRight, Bell, ChevronRight, Clock3, Users } from 'lucide-react'
import Link from 'next/link'

import { loadMembers } from '@/src/features/households/components/member-list'
import { initials } from '@/src/features/households/components/pantry-header'
import { activityTitle, dateTime } from '@/src/features/products/activity'
import { ReminderConsentForm } from '@/src/features/reminders/reminder-forms'
import { loadSettings } from '@/src/features/reminders/reminder-settings'
import { createClient } from '@/src/lib/supabase/server'
import styles from './dashboard.module.css'

export async function OverviewSidebar({
  householdId,
  membershipId,
  isOwner,
}: {
  householdId: number
  membershipId: number
  isOwner: boolean
}) {
  const supabase = await createClient()
  const [members, reminders, activity] = await Promise.all([
    loadMembers(householdId),
    loadSettings(membershipId),
    supabase.rpc('household_activity', { p_household_id: householdId, p_limit: 3 }),
  ])
  const settings = reminders.data
  return (
    <div className="grid gap-5">
      <section className={styles.card} aria-labelledby="overview-household">
        <div className={styles.title}>
          <h2 id="overview-household">
            <Users aria-hidden />
            Household
          </h2>
          <a href="#manage">
            Manage <ArrowRight size={17} aria-hidden />
          </a>
        </div>
        {members?.length ? (
          <a className={styles.people} href="#household-members">
            <span className="flex pl-2" aria-hidden>
              {members.slice(0, 3).map((member) => (
                <span key={member.membership_id} className={styles.avatar}>
                  {initials(member.name)}
                </span>
              ))}
            </span>
            {members.length} {members.length === 1 ? 'member' : 'members'}
            <ChevronRight className="ml-auto" size={18} aria-hidden />
          </a>
        ) : (
          <p role="alert">Unable to load household members. Refresh to try again.</p>
        )}
        {reminders.error || !settings ? (
          <p role="alert">Unable to load reminder settings.</p>
        ) : (
          <div className={styles.reminder}>
            <Bell size={21} aria-hidden />
            <div>
              <strong>Email reminders</strong>
              <div id="reminder-summary">
                {settings.time_zone ? (
                  <p>6 p.m. · {settings.time_zone}</p>
                ) : isOwner ? (
                  <a href="#reminder-time-zone">Confirm household time zone</a>
                ) : (
                  <p>Ask an owner to confirm the time zone.</p>
                )}
                {!settings.verified_email && <p>Verify your email address to opt in.</p>}
              </div>
            </div>
            <ReminderConsentForm
              membershipId={membershipId}
              subscribed={settings.subscribed}
              available={Boolean(settings.verified_email && settings.time_zone)}
              asSwitch
            />
          </div>
        )}
      </section>
      <section className={styles.card} aria-labelledby="overview-activity">
        <div className={styles.title}>
          <h2 id="overview-activity">
            <Clock3 aria-hidden />
            Recent activity
          </h2>
          <Link href="/activity">
            View all <ArrowRight size={17} aria-hidden />
          </Link>
        </div>
        {activity.error ? (
          <p role="alert">Unable to load activity. Refresh to try again.</p>
        ) : !activity.data.length ? (
          <p className="py-4">No activity yet</p>
        ) : (
          <ol>
            {activity.data.map((entry) => (
              <li className={styles.event} key={entry.id}>
                <span>
                  <b>{entry.actor_name || 'Unknown member'}</b> · {activityTitle(entry)}
                </span>
                <time dateTime={entry.occurred_at}>
                  {dateTime.format(new Date(entry.occurred_at))} UTC
                </time>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

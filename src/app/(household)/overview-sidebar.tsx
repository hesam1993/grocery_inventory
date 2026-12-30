import { ArrowRight, Bell, Clock3 } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { PanelError } from '@/src/features/households/components/panel-error'

import { loadMembers } from '@/src/features/households/components/member-list'
import { initials } from '@/src/features/households/components/pantry-header'
import { activityTitle, dateTime } from '@/src/features/products/activity'
import { ReminderConsentForm } from '@/src/features/reminders/reminder-forms'
import { loadSettings } from '@/src/features/reminders/reminder-settings'
import { createClient } from '@/src/lib/supabase/server'
import { HouseholdManagement, type ManagementPanels } from './household-management'
import styles from './dashboard.module.css'

export function OverviewSidebar({
  householdId,
  membershipId,
  isOwner,
  panels,
}: {
  householdId: number
  membershipId: number
  isOwner: boolean
  panels: ManagementPanels
}) {
  return (
    <div className="grid gap-5">
      <section className={styles.card} aria-labelledby="overview-household">
        <Suspense fallback={<p role="status">Loading household members…</p>}>
          <MemberSummary householdId={householdId} isOwner={isOwner} panels={panels} />
        </Suspense>
        <Suspense fallback={<p role="status">Loading reminder settings…</p>}>
          <ReminderSummary membershipId={membershipId} isOwner={isOwner} />
        </Suspense>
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
        <Suspense fallback={<p role="status">Loading recent activity…</p>}>
          <RecentActivity householdId={householdId} />
        </Suspense>
      </section>
    </div>
  )
}

async function RecentActivity({ householdId }: { householdId: number }) {
  const supabase = await createClient()
  const activity = await supabase.rpc('household_activity', {
    p_household_id: householdId,
    p_limit: 3,
  })
  if (activity.error) return <PanelError label="recent activity" />
  if (!activity.data.length) return <p className="py-4">No activity yet</p>
  return (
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
  )
}

async function ReminderSummary({
  membershipId,
  isOwner,
}: {
  membershipId: number
  isOwner: boolean
}) {
  const settings = await loadSettings(membershipId)
  if (!settings) return <PanelError label="reminder settings" />
  return (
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
        available={settings.available}
        switchDescriptionId="reminder-summary"
      />
    </div>
  )
}

async function MemberSummary({
  householdId,
  isOwner,
  panels,
}: {
  householdId: number
  isOwner: boolean
  panels: ManagementPanels
}) {
  const members = await loadMembers(householdId)
  return (
    <HouseholdManagement
      members={members}
      canManage={isOwner}
      panels={panels}
      summary={
        members?.length ? (
          <>
            <span className="flex pl-2" aria-hidden>
              {members.slice(0, 3).map((member) => (
                <span key={member.membership_id} className={styles.avatar}>
                  {initials(member.name)}
                </span>
              ))}
            </span>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </>
        ) : null
      }
    />
  )
}

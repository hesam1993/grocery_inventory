import { ChevronDown, House } from 'lucide-react'
import Image from 'next/image'
import { Suspense, type ReactNode } from 'react'

import { PantryFeedback } from '@/src/features/products/pantry-feedback'
import { ReminderSettings } from '../../reminders/reminder-settings'
import { PanelError } from './panel-error'
import { VerifiedBar } from './pantry-navigation'
import { HouseholdDialog } from './household-dialog'
import { RenameHouseholdForm } from './rename-household-form'
import { MemberList } from './member-list'
import { getHouseholdAccess } from '../access'
import styles from './pantry.module.css'

export type PantrySection = 'dashboard' | 'inventory' | 'shopping-list' | 'activity'

export function initials(name: unknown, email?: string) {
  const words = typeof name === 'string' ? name.trim().split(/\s+/) : []
  const first = words[0] || email || ''
  const last = words.length > 1 ? words.at(-1)! : ''
  return ((Array.from(first)[0] ?? '') + (Array.from(last)[0] ?? '')).toUpperCase() || '?'
}

export function PantryPage({
  section,
  shoppingCount,
  children,
}: {
  section: PantrySection
  shoppingCount?: number | null
  children: ReactNode
}) {
  return (
    <>
      <PantryHeader section={section} shoppingCount={shoppingCount} />
      <main className="mx-auto space-y-4">{children}</main>
      {section === 'dashboard' ? (
        <Suspense fallback={<p role="status">Loading latest change…</p>}>
          <LatestChange />
        </Suspense>
      ) : (
        <LatestChange />
      )}
    </>
  )
}

async function LatestChange() {
  const access = await getHouseholdAccess()
  if (access.status !== 'verified' || !access.membership) return null
  const householdId = access.membership.house_id
  const { data, error } = await access.supabase
    .rpc('latest_pantry_action', {
      p_household_id: householdId,
    })
    .maybeSingle()
  if (error) return <PanelError label="latest change" />
  return <PantryFeedback householdId={householdId} action={data} />
}

async function PantryHeader({
  section,
  shoppingCount,
}: {
  section: PantrySection
  shoppingCount?: number | null
}) {
  const access = await getHouseholdAccess()
  if (access.status !== 'verified' || !access.membership?.households) return null

  const { claims, membership, supabase } = access
  const name = membership.households.name
  let total: number | null = shoppingCount ?? null
  if (shoppingCount === undefined) {
    const { count, error } = await supabase
      .from('shopping_list')
      .select('id', { count: 'exact', head: true })
      .eq('house_id', membership.house_id)
    if (!error) total = count
  }

  return (
    <VerifiedBar section={section} total={total}>
      <HouseholdDialog
        key={access.scope}
        name={name}
        trigger={
          <>
            <House size={20} aria-hidden />
            <span>{name}</span>
            <ChevronDown size={16} aria-hidden />
            <b aria-hidden>{initials(claims.user_metadata?.name, claims.email)}</b>
          </>
        }
      >
        {membership.role === 'owner' ? (
          <RenameHouseholdForm id={membership.house_id} name={name} />
        ) : (
          <strong>{name}</strong>
        )}
        <Suspense fallback={<p role="status">Loading household members…</p>}>
          <MemberList householdId={membership.house_id} />
        </Suspense>
        <Suspense fallback={<p role="status">Loading reminder settings…</p>}>
          <ReminderSettings
            membershipId={membership.id}
            isOwner={membership.role === 'owner'}
            timeZoneControl={section === 'dashboard' ? 'anchor' : 'link'}
          />
        </Suspense>
      </HouseholdDialog>
    </VerifiedBar>
  )
}

export function PantryHero({
  title,
  count,
  summary,
  children,
}: {
  title: string
  count?: number
  summary?: string
  children?: ReactNode
}) {
  return (
    <div className={styles.hero}>
      <Image src="/pantry/market.webp" alt="" width={1100} height={550} unoptimized />
      <h1>{title}</h1>
      {count === undefined && summary && <p>{summary}</p>}
      {count !== undefined && (
        <p>
          {count} {count === 1 ? 'product' : 'products'}
          {summary && ` · ${summary}`}
        </p>
      )}
      {children}
    </div>
  )
}

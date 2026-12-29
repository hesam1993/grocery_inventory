import { ChevronDown, House, ShoppingBasket } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { PantryFeedback } from '@/src/features/products/pantry-feedback'
import { ReminderSettings } from '../../reminders/reminder-settings'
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
      <LatestChange />
    </>
  )
}

async function LatestChange() {
  const access = await getHouseholdAccess()
  if (access.status !== 'verified' || !access.membership) return null
  const householdId = access.membership.house_id
  const { data } = await access.supabase.rpc('latest_pantry_action', {
    p_household_id: householdId,
  }).maybeSingle()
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
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand}>
          <ShoppingBasket size={34} strokeWidth={2.4} aria-hidden />
          My Pantry
        </Link>
        <nav aria-label="Household">
          <Link href="/inventory" aria-current={section === 'inventory' ? 'page' : undefined}>
            Inventory
          </Link>
          <Link
            href="/shopping-list"
            aria-current={section === 'shopping-list' ? 'page' : undefined}
            aria-label={
              total === null ? 'Shopping list, count unavailable' : `Shopping list (${total})`
            }
          >
            Shopping list <span>{total ?? '–'}</span>
          </Link>
          <Link href="/activity" aria-current={section === 'activity' ? 'page' : undefined}>
            Activity
          </Link>
        </nav>
        <HouseholdDialog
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
          <MemberList householdId={membership.house_id} />
          <ReminderSettings
            membershipId={membership.id}
            isOwner={membership.role === 'owner'}
            timeZoneControl={section === 'dashboard' ? 'anchor' : 'link'}
          />
        </HouseholdDialog>
      </div>
    </header>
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

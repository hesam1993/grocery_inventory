import { ArrowRight, ChevronRight, ShoppingCart } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { PanelError } from '@/src/features/households/components/panel-error'
import { LogoutButton } from '@/src/features/auth/components/logout-button'
import { getHouseholdAccess } from '@/src/features/households/access'
import { CreateHouseholdForm } from '@/src/features/households/components/create-household-form'
import { HouseholdInvitations } from '@/src/features/households/components/household-invitations'
import { RenameHouseholdForm } from '@/src/features/households/components/rename-household-form'
import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { PantryLoading } from '@/src/app/(household)/pantry-loading'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { ReminderSettings } from '@/src/features/reminders/reminder-settings'
import { ProductSummary } from '@/src/features/products/product-summary'
import { shoppingItems } from '@/src/features/products/shopping-items'
import { createClient } from '@/src/lib/supabase/server'

import { OverviewSidebar } from './overview-sidebar'
import styles from './dashboard.module.css'

export default function HomePage() {
  return (
    <Suspense fallback={<PantryLoading section="dashboard" />}>
      <VerifiedHousehold>
        <Dashboard />
      </VerifiedHousehold>
    </Suspense>
  )
}

async function Dashboard() {
  const access = await getHouseholdAccess()
  if (access.status === 'signed-out') {
    redirect('/login')
  }
  if (access.status === 'unavailable') {
    return <p role="alert">Unable to load your household. Refresh to try again.</p>
  }

  const { claims, membership } = access
  const household = membership?.households
  const isOwner = membership?.role === 'owner'

  if (!household || !membership) {
    return (
      <PantryPage section="dashboard">
        <h1 className="text-2xl font-semibold">Create a household</h1>
        <p>Welcome, {claims.email}</p>
        <CreateHouseholdForm />
        <section aria-labelledby="join-household">
          <h2 id="join-household" className="font-semibold">
            Join a household
          </h2>
          <p className="text-sm">Open the invitation link shared by a household owner.</p>
        </section>
        <LogoutButton />
      </PantryPage>
    )
  }

  const [inventory, shopping] = await Promise.all([
    access.supabase
      .from('products')
      .select('id', { head: true, count: 'exact' })
      .eq('house_id', household.id)
      .is('archived_at', null),
    access.supabase
      .from('shopping_list')
      .select('id,name,quantity,unit', { count: 'exact' })
      .eq('house_id', household.id)
      // The view returns trimmed nonnegative text, so "0" sorts before every positive value.
      .order('quantity')
      .order('name')
      .order('id')
      .limit(5),
  ])
  const preview = shopping.data && shoppingItems(shopping.data)
  const total = shopping.count
  const summary =
    total === null
      ? 'Shopping count unavailable'
      : total === 0
        ? 'All stocked up'
        : total === 1
          ? '1 needs restocking'
          : `${total} need restocking`

  return (
    <PantryPage section="dashboard" shoppingCount={total}>
      <PantryHero title={household.name} count={inventory.count ?? undefined} summary={summary}>
        <Link href="/inventory">
          View inventory <ArrowRight size={18} aria-hidden />
        </Link>
      </PantryHero>
      {inventory.error && (
        <p role="alert">Unable to load the inventory count. Refresh to try again.</p>
      )}
      <div className={styles.overview}>
        <section className={styles.card} aria-labelledby="restock-title">
          <div className={styles.title}>
            <h2 id="restock-title">
              <ShoppingCart aria-hidden />
              Needs restocking
            </h2>
            {total !== null && <span className={styles.total}>{total}</span>}
          </div>
          {!preview || total === null ? (
            <p role="alert">Unable to load the shopping list. Refresh to try again.</p>
          ) : total === 0 ? (
            <p className="py-8 text-center">
              {inventory.count === 0 ? 'Your inventory is empty.' : 'All stocked up'}
            </p>
          ) : (
            <ul>
              {preview.map((product) => (
                <li key={product.id}>
                  <Link
                    className={styles.product}
                    href={`/shopping-list?restock=${product.id}`}
                    aria-haspopup="dialog"
                  >
                    <ProductSummary name={product.name} status={product.status}>
                      {product.quantity} {product.unit} on hand
                    </ProductSummary>
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link className={styles.more} href="/shopping-list">
            View shopping list <ArrowRight size={17} aria-hidden />
          </Link>
        </section>
        <OverviewSidebar
          householdId={household.id}
          membershipId={membership.id}
          isOwner={isOwner}
          panels={{
            invitations: isOwner && (
              <Suspense fallback={<p role="status">Loading invitations…</p>}>
                <OwnerInvitations />
              </Suspense>
            ),
            reminders: (
              <Suspense fallback={<p role="status">Loading reminder settings…</p>}>
                <ReminderSettings membershipId={membership.id} isOwner={isOwner} />
              </Suspense>
            ),
            householdName: isOwner ? (
              <RenameHouseholdForm id={household.id} name={household.name} />
            ) : (
              <>
                <strong>{household.name}</strong>
                <p>Only an owner can rename this household.</p>
              </>
            ),
            account: (
              <>
                <p>
                  Signed in as <strong>{claims.email}</strong>
                </p>
                <LogoutButton />
              </>
            ),
          }}
        />
      </div>
    </PantryPage>
  )
}

async function OwnerInvitations() {
  const supabase = await createClient()
  const { data: invitations, error } = await supabase
    .from('household_invitations')
    .select('id, expires_at')
    .order('expires_at', { ascending: false })

  if (error) {
    return <PanelError label="invitations" />
  }

  return <HouseholdInvitations invitations={invitations} />
}

import { ArrowRight, Clock3 } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import { historyLimit, historyPage } from '@/src/features/products/history-page'
import type { Database } from '@/src/types/database.types'

type Entry = Database['public']['Functions']['household_activity']['Returns'][number]

const labels = new Map([
  ['added', 'Added'],
  ['undo', 'Undid stock change for'],
  ['undo_add', 'Undid addition of'],
  ['undo_edit', 'Undid edit to'],
  ['edit', 'Edited'],
  ['archive', 'Archived'],
  ['restore', 'Restored'],
  ['consume', 'Consumed'],
  ['restock', 'Restocked'],
  ['correction', 'Corrected count for'],
])
const dateTime = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export default function ActivityPage({ searchParams }: PageProps<'/activity'>) {
  return (
    <Suspense fallback={<p className="p-6">Loading activity…</p>}>
      <VerifiedHousehold>
        <PantryPage section="activity">
          <Activity searchParams={searchParams} />
        </PantryPage>
      </VerifiedHousehold>
    </Suspense>
  )
}

async function Activity({ searchParams }: Pick<PageProps<'/activity'>, 'searchParams'>) {
  const membership = await requireMembership()
  const { before } = await searchParams
  const cursor =
    typeof before === 'string'
      ? z.coerce.number().int().positive().safeParse(before).data
      : undefined
  if (!membership) return <p role="alert">Unable to load activity. Reload to try again.</p>
  const { supabase, householdId, householdName } = membership
  const { data, error } = await supabase.rpc('household_activity', {
    p_household_id: householdId,
    p_before: cursor,
    p_limit: historyLimit,
  })
  const { entries, older } = historyPage(data)
  return (
    <>
      <PantryHero
        title="Activity"
        summary={`Recent changes in ${householdName ?? 'your household'}`}
      >
        <Link href="/inventory">
          View inventory <ArrowRight size={18} aria-hidden />
        </Link>
      </PantryHero>
      {error ? (
        <p role="alert">Unable to load activity. Reload to try again.</p>
      ) : !entries?.length ? (
        <p className="rounded-2xl border border-[#dde3db] bg-white p-10 text-center font-semibold">
          {cursor ? 'No older changes' : 'No activity yet'}
        </p>
      ) : (
        <ol className="divide-y divide-[#dde3db] rounded-2xl border border-[#dde3db] bg-white">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex items-center gap-3 px-3 py-4 text-sm sm:p-6 sm:text-base"
            >
              <Clock3 size={20} className="shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <Link
                  className="font-bold hover:underline"
                  href={`/inventory?stock=${entry.product_id}`}
                >
                  {entry.previous_name
                    ? `${entry.kind === 'undo_edit' ? 'Undid rename of' : 'Renamed'} ${entry.previous_name} to ${entry.product_name}`
                    : `${labels.get(entry.kind) ?? entry.kind} ${entry.product_name}`}
                </Link>
                <ChangeDetails entry={entry} />
                <p className="mt-1 text-xs text-[#526258] sm:text-sm">
                  {entry.actor_name || 'Unknown member'} ·{' '}
                  <time dateTime={entry.occurred_at}>
                    {dateTime.format(new Date(entry.occurred_at))} UTC
                  </time>
                </p>
              </div>
              <em className="text-xs whitespace-nowrap text-[#526258] sm:text-sm">
                {entry.this_session ? 'This session' : 'Earlier'}
              </em>
            </li>
          ))}
        </ol>
      )}
      {(cursor || older) && (
        <nav aria-label="Activity pages" className="flex gap-6 font-semibold underline">
          {cursor && (
            <Link className="py-3" href="/activity">
              Latest changes
            </Link>
          )}
          {older && (
            <Link className="py-3" href={`/activity?before=${older}`}>
              Older changes
            </Link>
          )}
        </nav>
      )}
    </>
  )
}

function ChangeDetails({ entry }: { entry: Entry }) {
  if (entry.new_quantity != null) {
    return (
      <p className="tabular-nums">
        {entry.old_quantity} → {entry.new_quantity} {entry.unit}
      </p>
    )
  }
  if (entry.kind === 'added') return <p>0 {entry.unit}</p>
  if (entry.kind !== 'edit' && entry.kind !== 'undo_edit') return null

  const priorUnit = entry.previous_unit ?? entry.unit
  function quantity(value: string | null, unit: string) {
    return value == null ? 'Unset' : `${value} ${unit}`
  }
  return (
    <div className="tabular-nums">
      {entry.previous_category && (
        <p>
          {entry.previous_category} → {entry.category}
        </p>
      )}
      {entry.previous_unit && (
        <p>
          Unit {priorUnit} → {entry.unit}
        </p>
      )}
      {entry.previous_minimum !== entry.minimum && (
        <p>
          Minimum {quantity(entry.previous_minimum, priorUnit)} →{' '}
          {quantity(entry.minimum, entry.unit)}
        </p>
      )}
      {entry.previous_target !== entry.target && (
        <p>
          Target {quantity(entry.previous_target, priorUnit)} → {quantity(entry.target, entry.unit)}
        </p>
      )}
    </div>
  )
}

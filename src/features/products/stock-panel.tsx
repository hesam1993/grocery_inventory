import Link from 'next/link'

import { createClient } from '@/src/lib/supabase/server'

import { ProductArchiveForm } from './product-archive-form'
import { StockForm } from './stock-form'

const pageSize = 25
const movementLabels = new Map([
  ['opening', 'Opening stock'],
  ['consume', 'Consumption'],
  ['restock', 'Restock'],
  ['correction', 'Count correction'],
])
const dateTime = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export async function StockPanel({
  householdId,
  actorId,
  productId,
  before,
}: {
  householdId: number
  actorId: string
  productId: number
  before?: number
}) {
  const supabase = await createClient()
  const { data: product, error } = await supabase
    .from('products')
    .select('id,name,unit,quantity::text,stock_version::text,archived_at')
    .eq('house_id', householdId)
    .eq('id', productId)
    .maybeSingle()

  if (error || !product) {
    return (
      <>
        <Link href="/inventory" className="underline">
          Back to inventory
        </Link>
        <p role="alert">This product is unavailable.</p>
      </>
    )
  }

  const historyQuery = supabase
    .from('stock_history')
    .select('id,old_quantity::text,new_quantity::text,movement_type,actor_name,created_at')
    .eq('product_id', product.id)
    .order('id', { ascending: false })
    .limit(pageSize + 1)
  const { data: history, error: historyError } = await (before === undefined
    ? historyQuery
    : historyQuery.lt('id', before))
  const entries = history?.slice(0, pageSize)
  const older = history && history.length > pageSize ? entries?.at(-1)?.id : undefined

  const archived = product.archived_at !== null

  return (
    <>
      <Link
        href={archived ? '/inventory?archived=1' : '/inventory'}
        className="inline-block underline"
      >
        {archived ? 'Back to archived products' : 'Back to inventory'}
      </Link>
      <h1 className="text-2xl font-semibold">{product.name}</h1>
      <p>
        {archived ? 'Stock when archived' : 'In stock'}: {product.quantity} {product.unit}
      </p>
      {!archived && (
        <StockForm
          key={product.id}
          householdId={householdId}
          actorId={actorId}
          productId={product.id}
          unit={product.unit}
          version={product.stock_version}
        />
      )}
      <ProductArchiveForm
        key={`${product.id}:${product.stock_version}:${product.unit}`}
        householdId={householdId}
        actorId={actorId}
        productId={product.id}
        unit={product.unit}
        version={product.stock_version}
        archived={archived}
      />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Stock history</h2>
        {historyError && (
          <p role="alert">Unable to load stock history. Reload the page to try again.</p>
        )}
        {entries?.length === 0 && <p>No stock movements recorded on this page.</p>}
        {!!entries?.length && (
          <ul className="divide-y border-y">
            {entries.map((entry) => (
              <li key={entry.id} className="py-2">
                <p>{movementLabels.get(entry.movement_type) ?? entry.movement_type}</p>
                <p>
                  {entry.old_quantity} → {entry.new_quantity} {product.unit}
                </p>
                <p className="text-sm">
                  {entry.actor_name ?? 'Unknown member'} ·{' '}
                  <time dateTime={entry.created_at}>
                    {dateTime.format(new Date(entry.created_at))} UTC
                  </time>
                </p>
              </li>
            ))}
          </ul>
        )}
        <nav className="flex gap-4" aria-label="Stock history pages">
          {before !== undefined && (
            <Link href={`/inventory?stock=${product.id}`} className="underline">
              Latest entries
            </Link>
          )}
          {older !== undefined && (
            <Link href={`/inventory?stock=${product.id}&before=${older}`} className="underline">
              Older entries
            </Link>
          )}
        </nav>
      </section>
    </>
  )
}

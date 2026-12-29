'use client'

import { useRouter } from 'next/navigation'
import { useLayoutEffect, useState } from 'react'

import { PantryDialog } from '../households/components/pantry-dialog'
import { changeStock } from './actions'
import { parseQuantity, type StockUnit } from './stock-units'
import { useProductSubmission } from './use-product-submission'

export function StockForm({
  householdId,
  actorId,
  productId,
  unit,
  version,
  purchase,
}: {
  householdId: number
  actorId: string
  productId: number
  unit: string
} & (
  | { version: string; purchase?: never }
  | { version?: never; purchase: { name: string; quantity: string; suggested?: string | null } }
)) {
  const router = useRouter()
  const restockOnly = !!purchase

  const { action, result, pending, retry } = useProductSubmission(changeStock)
  const [movement, setMovement] = useState(restockOnly ? 'restock' : 'consume')
  const [amount, setAmount] = useState(purchase?.suggested ?? '')
  const [basis, setBasis] = useState({ unit, version })
  const review = result.status === 'review'

  // Server Action redirects lack router.replace's scroll:false option. Restore
  // the list after Next has handled scrolling in the navigation commit.
  useLayoutEffect(() => {
    if (!restockOnly || !pending) return
    const top = window.scrollY
    return () => {
      queueMicrotask(() => {
        if (location.pathname === '/shopping-list' && !location.search) {
          window.scrollTo({ top, behavior: 'instant' })
        }
      })
    }
  }, [restockOnly, pending])

  function dismiss() {
    if (!pending) router.replace('/shopping-list', { scroll: false })
  }

  const form = (
    <form action={action} className="space-y-4">
      <fieldset className="space-y-4" disabled={pending || review || retry}>
        {!purchase && <legend className="text-lg font-semibold">Record a stock movement</legend>}
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="actorId" value={actorId} />
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="unit" value={basis.unit} />
        {!purchase && <input type="hidden" name="version" value={basis.version} />}
        {restockOnly ? (
          <>
            <input type="hidden" name="purchase" value="1" />
            <input type="hidden" name="movement" value="restock" />
          </>
        ) : (
          <div className="grid gap-1">
            <label htmlFor="stock-movement">Movement</label>
            <select
              id="stock-movement"
              name="movement"
              value={movement}
              onChange={(event) => {
                setMovement(event.target.value)
                setAmount('')
                setBasis({ unit, version })
              }}
              className="rounded-md border p-2"
            >
              <option value="consume">Consume</option>
              <option value="restock">Restock</option>
              <option value="correction">Correct count</option>
            </select>
          </div>
        )}
        <div className="grid gap-1">
          <label htmlFor="stock-amount">
            {`${restockOnly ? 'Amount bought' : movement === 'correction' ? 'Counted amount' : 'Amount'} (${basis.unit})`}
          </label>
          <input
            id="stock-amount"
            name="amount"
            required
            inputMode={basis.unit === 'each' ? 'numeric' : 'decimal'}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="rounded-md border p-2"
          />
        </div>
      </fieldset>
      {'message' in result && <p role="alert">{result.message}</p>}
      {result.status === 'session-expired' && (
        <a href="/login" target="_blank" rel="noopener" className="underline">
          Sign in in a new tab
        </a>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {review ? (
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Review current stock
          </button>
        ) : (
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-emerald-700 px-4 py-2 text-white disabled:opacity-50"
          >
            {pending
              ? 'Saving…'
              : retry
                ? 'Retry save'
                : restockOnly
                  ? 'Confirm purchase'
                  : 'Save stock movement'}
          </button>
        )}
        {purchase && (
          <button type="button" disabled={pending} onClick={dismiss}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )

  if (!purchase) return form
  const bought = pending && parseQuantity(amount, basis.unit as StockUnit)
  return (
    <PantryDialog title={`Restock ${purchase.name}`} pending={pending} dismiss={dismiss}>
      <p className="mb-4">
        In stock: {purchase.quantity} {unit}
      </p>
      <p role="status" className="font-semibold text-amber-900 wrap-anywhere">
        {pending &&
          (bought && bought.thousandths > BigInt(0)
            ? `Pending +${bought.text} ${basis.unit}`
            : 'Checking amount…')}
      </p>
      {form}
    </PantryDialog>
  )
}

'use client'

import { useState } from 'react'

import { changeProductArchive } from './actions'
import { useProductSubmission } from './use-product-submission'

export function ProductArchiveForm({
  householdId,
  actorId,
  productId,
  unit,
  version,
  archived,
}: {
  householdId: number
  actorId: string
  productId: number
  unit: string
  version: string
  archived: boolean
}) {
  const { action, result, pending, retry } = useProductSubmission(
    changeProductArchive,
    archived ? '/inventory' : '/inventory?archived=1',
  )
  const [count, setCount] = useState('')
  const review = result.status === 'review'
  const label = archived ? 'Confirm count and restore' : 'Archive product'

  return (
    <form action={action} className="space-y-3">
      <fieldset disabled={pending || retry || review} className="space-y-3">
        {archived && <legend className="text-lg font-semibold">Restore product</legend>}
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="actorId" value={actorId} />
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="unit" value={unit} />
        <input type="hidden" name="version" value={version} />
        <input type="hidden" name="operation" value={archived ? 'restore' : 'archive'} />
        {archived && (
          <div className="grid gap-1">
            <label htmlFor="restore-count">Count currently on hand ({unit})</label>
            <input
              id="restore-count"
              name="count"
              value={count}
              onChange={(event) => setCount(event.target.value)}
              inputMode={unit === 'each' ? 'numeric' : 'decimal'}
              required
              className="rounded-md border p-2"
            />
          </div>
        )}
      </fieldset>
      {'message' in result && <p role="alert">{result.message}</p>}
      {result.status === 'session-expired' && (
        <a href="/login" target="_blank" rel="noopener" className="underline">
          Sign in in a new tab
        </a>
      )}
      {review ? (
        <button type="button" className="underline" onClick={() => window.location.reload()}>
          Review product
        </button>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className="rounded-md border px-4 py-2 disabled:opacity-50"
        >
          {pending ? 'Saving…' : retry ? 'Retry save' : label}
        </button>
      )}
    </form>
  )
}

'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'

import { editProduct, saveProduct } from './actions'
import { stockUnits } from './stock-units'
import { useProductSubmission } from './use-product-submission'

type Category = { id: number; name: string }

export type ProductSettings = {
  id: number
  name: string
  category_id: number
  unit: string
  unit_locked: boolean
  min_quantity: string | null
  target_quantity: string | null
}

export function ProductForm({
  householdId,
  actorId,
  categories,
  product,
}: {
  householdId: number
  actorId: string
  categories: Category[]
  product?: ProductSettings
}) {
  const creation = useProductSubmission(saveProduct, '/inventory')
  const [editResult, editAction, editPending] = useActionState(editProduct, { status: 'idle' })
  const { action, result, pending, retry } = product
    ? { action: editAction, result: editResult, pending: editPending, retry: false }
    : creation
  const review = result.status === 'review'
  const [name, setName] = useState(product?.name ?? '')
  const [category, setCategory] = useState(product?.category_id.toString() ?? '')
  const [unit, setUnit] = useState(product?.unit ?? 'each')
  const [replenish, setReplenish] = useState(product?.min_quantity != null)
  const [minimum, setMinimum] = useState(product?.min_quantity ?? '')
  const [target, setTarget] = useState(product?.target_quantity ?? '')
  const [opening, setOpening] = useState('')

  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={pending || review || retry} className="space-y-4">
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="actorId" value={actorId} />
        {product && (
          <>
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="expectedUnit" value={product.unit} />
          </>
        )}
        <div className="grid gap-1">
          <label htmlFor="product-name">Product name</label>
          <input
            id="product-name"
            name="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="rounded-md border p-2"
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor="product-category">Category</label>
          <select
            id="product-category"
            name="category"
            required
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="rounded-md border p-2"
          >
            <option value="" disabled>
              Choose a category
            </option>
            {categories.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="product-unit">Stock unit</label>
          <select
            id="product-unit"
            name="unit"
            value={unit}
            disabled={product?.unit_locked}
            onChange={(event) => {
              setUnit(event.target.value)
              setMinimum('')
              setTarget('')
              setOpening('')
            }}
            className="rounded-md border p-2"
          >
            {stockUnits.map((stockUnit) => (
              <option key={stockUnit}>{stockUnit}</option>
            ))}
          </select>
          {product?.unit_locked && (
            <>
              <input type="hidden" name="unit" value={unit} />
              <p className="text-sm">The stock unit is locked after the first stock movement.</p>
            </>
          )}
        </div>
        {!product && (
          <div className="grid gap-1">
            <label htmlFor="opening-stock">Opening stock ({unit})</label>
            <input
              id="opening-stock"
              name="openingQuantity"
              inputMode={unit === 'each' ? 'numeric' : 'decimal'}
              value={opening}
              onChange={(event) => setOpening(event.target.value)}
              placeholder="0"
              className="rounded-md border p-2"
            />
          </div>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="replenish"
            checked={replenish}
            onChange={(event) => setReplenish(event.target.checked)}
          />
          Set minimum and target
        </label>
        {replenish && (
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 text-sm">Replenishment quantities in {unit}</legend>
            <div className="grid gap-1">
              <label htmlFor="product-minimum">Minimum</label>
              <input
                id="product-minimum"
                name="minimum"
                required
                inputMode={unit === 'each' ? 'numeric' : 'decimal'}
                value={minimum}
                onChange={(event) => setMinimum(event.target.value)}
                className="min-w-0 rounded-md border p-2"
              />
            </div>
            <div className="grid gap-1">
              <label htmlFor="product-target">Target</label>
              <input
                id="product-target"
                name="target"
                required
                inputMode={unit === 'each' ? 'numeric' : 'decimal'}
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                className="min-w-0 rounded-md border p-2"
              />
            </div>
          </fieldset>
        )}
      </fieldset>
      {'message' in result && <p role="alert">{result.message}</p>}
      {result.status === 'session-expired' && (
        <a href="/login" target="_blank" rel="noopener" className="underline">
          Sign in in a new tab
        </a>
      )}
      <div className="flex items-center gap-4">
        <button
          type="submit"
          className="rounded-md bg-emerald-700 px-4 py-2 text-white disabled:opacity-50"
          disabled={pending || review}
        >
          {pending ? 'Saving…' : retry ? 'Retry save' : 'Save product'}
        </button>
        {review && (
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Review product
          </button>
        )}
        <Link className="underline" href="/inventory">
          Cancel
        </Link>
      </div>
    </form>
  )
}

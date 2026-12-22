'use client'

import { X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useContext, useLayoutEffect, useRef, useState } from 'react'

import { HouseholdVisible } from '../households/components/household-view'
import { saveProduct } from './actions'
import styles from './product-dialog.module.css'
import { stockUnits } from './stock-units'
import { useProductSubmission } from './use-product-submission'

type Category = { id: number; name: string }

export type ProductSettings = {
  id: number
  name: string
  category_id: number
  unit: string
  unit_locked: boolean
  quantity: string
  stock_version: string
  min_quantity: string | null
  target_quantity: string | null
}

export function ProductForm({
  householdId,
  actorId,
  categories: currentCategories,
  product: currentProduct,
}: {
  householdId: number
  actorId: string
  categories: Category[] | null
  product?: ProductSettings | null
}) {
  // The version and unit must stay paired with the draft across household refreshes.
  const [product] = useState(currentProduct)
  const [categories] = useState(currentCategories)
  const unavailable = currentProduct === null || currentCategories === null
  const { action, result, pending, retry } = useProductSubmission(saveProduct, '/inventory')
  const review = result.status === 'review'
  const [name, setName] = useState(product?.name ?? '')
  const [category, setCategory] = useState(product?.category_id.toString() ?? '')
  const [unit, setUnit] = useState(product?.unit ?? 'each')
  const [replenish, setReplenish] = useState(product?.min_quantity != null)
  const [minimum, setMinimum] = useState(product?.min_quantity ?? '')
  const [target, setTarget] = useState(product?.target_quantity ?? '')
  const [quantity, setQuantity] = useState(product?.quantity ?? '0')
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const visible = useContext(HouseholdVisible)
  useLayoutEffect(() => {
    const modal = dialog.current
    if (!visible || !modal) return
    if (!opener.current && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
    modal.showModal()
    modal.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
    return () => {
      modal.close()
      opener.current?.focus({ preventScroll: true })
    }
  }, [visible])

  if (product === null || !categories) {
    return (
      <div role="alert" className="mx-auto p-4">
        <p>This product is unavailable.</p>
        <Link href="/inventory" className="underline">
          Back to inventory
        </Link>
      </div>
    )
  }

  function dismiss() {
    if (!pending) router.replace('/inventory', { scroll: false })
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="product-heading"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 id="product-heading" className="text-2xl font-semibold">
          {product ? 'Edit product' : 'Add product'}
        </h2>
        <button
          type="button"
          aria-label="Close"
          disabled={pending}
          onClick={dismiss}
          className="grid place-items-center"
        >
          <X aria-hidden />
        </button>
      </div>
      <form action={action} className="space-y-4">
        <fieldset disabled={pending || review || retry || unavailable} className="space-y-4">
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="actorId" value={actorId} />
          {product && (
            <>
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="version" value={product.stock_version} />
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
                setQuantity('0')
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
          <div className="grid gap-1">
            <label htmlFor="product-quantity">On hand ({unit})</label>
            <input
              id="product-quantity"
              name="quantity"
              required
              inputMode={unit === 'each' ? 'numeric' : 'decimal'}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              placeholder="0"
              className="rounded-md border p-2"
            />
          </div>
          <label className="flex min-h-11 items-center gap-2">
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
        {unavailable && (
          <p role="alert">
            This product is unavailable. Your draft is still here.{' '}
            <button type="button" className="underline" onClick={() => router.refresh()}>
              Try again
            </button>
          </p>
        )}
        {'message' in result && <p role="alert">{result.message}</p>}
        {result.status === 'session-expired' && (
          <a href="/login" target="_blank" rel="noopener" className="underline">
            Sign in in a new tab
          </a>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="px-4 py-2 text-white disabled:opacity-50"
            disabled={pending || review || unavailable}
          >
            {pending ? 'Saving…' : retry ? 'Retry save' : 'Save product'}
          </button>
          {review && (
            <button type="button" className="underline" onClick={() => window.location.reload()}>
              Review product
            </button>
          )}
          <button type="button" disabled={pending} onClick={dismiss}>
            Cancel
          </button>
        </div>
      </form>
      {product && (
        <Link
          className="mt-2 inline-flex min-h-11 items-center underline"
          href={`/inventory?stock=${product.id}`}
        >
          Stock history and archive
        </Link>
      )}
    </dialog>
  )
}

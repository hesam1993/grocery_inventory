'use client'

import {
  Check,
  ChevronDown,
  History,
  LayoutGrid,
  List,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Tag,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useContext, useLayoutEffect, useRef, useState } from 'react'

import type { StepMovement } from './actions'
import { useStockSteps, type StockContext } from './use-stock-steps'
import { ProductSummary, statusLabels, type StockStatus } from './product-summary'
import { ProductView } from './product-view'
import styles from './product-list.module.css'

type Product = {
  id: number
  name: string
  category: string
  quantity: string
  unit: string
  status: StockStatus | null
  suggested_quantity?: string | null
}

const filters = ['all', 'available', 'low', 'empty'] as const
const labels = { all: 'All products', ...statusLabels }
const initial = {
  query: '',
  category: '',
  status: 'all' as (typeof filters)[number],
}

export function ProductList({
  products,
  section,
  savedId,
  stockContext,
}: {
  stockContext?: StockContext
  savedId?: number
  products: Product[]
  section: 'inventory' | 'shopping' | 'archive'
}) {
  const steps = useStockSteps()
  const controls = (product: Product) => (
    <StockControls
      product={product}
      {...steps.preview(product)}
      onStep={
        stockContext && !steps.paused
          ? (movement) => steps.tap(stockContext, product, movement)
          : undefined
      }
    />
  )
  const [grid] = useContext(ProductView)
  const [criteria, setCriteria] = useState(initial)
  const search = useRef<HTMLInputElement>(null)
  // Next keeps the previous route mounted under Activity during navigation.
  useLayoutEffect(() => () => setCriteria(initial), [])

  const archived = section === 'archive'
  const layout = grid && !archived ? styles.tiles : styles.rows
  const shopping = section === 'shopping'
  const categories = [...new Set(products.map((product) => product.category))].sort((a, b) =>
    a.localeCompare(b, 'en'),
  )
  const { query, category, status } = criteria
  const term = query.trim().toLowerCase()
  const matches = products.filter(
    (product) =>
      (!category || product.category === category) &&
      (status === 'all' || product.status === status) &&
      product.name.toLowerCase().includes(term),
  )

  // Keep the current filters stable until the full row arrives. An RPC receipt
  // gives us a balance, but no updated badge or suggested purchase.
  const visible = steps.receipts?.size
    ? matches.map((product) => {
        const quantity = steps.receipts?.get(product.id)
        return quantity === undefined
          ? product
          : { ...product, quantity, status: null, suggested_quantity: null }
      })
    : matches

  const [lastSave, setLastSave] = useState(savedId)
  if (savedId !== lastSave) {
    setLastSave(savedId)
    if (savedId && !visible.some((product) => product.id === savedId)) setCriteria(initial)
  }

  const feedback = steps.message && (
    <div className={styles.feedback} role="alert">
      {steps.message}
      {steps.retry && (
        <button type="button" onClick={steps.retry}>
          Retry change
        </button>
      )}
    </div>
  )

  if (!products.length)
    return (
      <div className={styles.empty}>
        {feedback}
        {!archived && <ViewControls />}
        <ShoppingBasket size={34} aria-hidden />
        {shopping ? (
          <h2 className="text-xl font-semibold">All stocked up</h2>
        ) : (
          <p>{archived ? 'No archived products.' : 'Your inventory is empty.'}</p>
        )}
      </div>
    )

  return (
    <>
      {!archived && (
        <div className={styles.tools}>
          <label>
            <Search size={20} aria-hidden />
            <input
              ref={search}
              type="search"
              aria-label="Search products"
              placeholder="Search products"
              value={query}
              onChange={(event) => setCriteria({ ...criteria, query: event.target.value })}
            />
          </label>
          <label>
            <Tag size={18} aria-hidden />
            <select
              aria-label="Category"
              value={category}
              onChange={(event) => setCriteria({ ...criteria, category: event.target.value })}
            >
              <option value="">All categories</option>
              {category && !categories.includes(category) && <option>{category}</option>}
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden />
          </label>
          <ViewControls />
        </div>
      )}
      {section === 'inventory' && (
        <div role="group" aria-label="Stock status" className={styles.filters}>
          {filters.map((key) => {
            const count =
              key === 'all'
                ? products.length
                : products.filter((product) => product.status === key).length
            return (
              <button
                key={key}
                type="button"
                aria-pressed={status === key}
                aria-label={`${labels[key]} (${count})`}
                onClick={() => setCriteria({ ...criteria, status: key })}
              >
                {labels[key]} <span>{count}</span>
              </button>
            )
          })}
        </div>
      )}
      <span className="sr-only" role="status">
        {visible.length} matching {visible.length === 1 ? 'product' : 'products'}
      </span>
      {!visible.length ? (
        <div className={styles.empty}>
          <ShoppingBasket size={34} aria-hidden />
          <h2 className="text-xl font-semibold">No matching products</h2>
          <button
            type="button"
            className={styles.clear}
            onClick={() => {
              setCriteria(initial)
              search.current?.focus()
            }}
          >
            Clear filters
          </button>
        </div>
      ) : shopping ? (
        <ShoppingRows controls={controls} layout={layout} products={visible} />
      ) : (
        <InventoryRows layout={layout} products={visible} archived={archived} controls={controls} />
      )}
      {feedback}
    </>
  )
}

type Controls = (product: Product) => React.ReactNode

function ShoppingRows({
  products,
  layout,
  controls,
}: {
  products: Product[]
  layout: string
  controls: Controls
}) {
  const router = useRouter()
  return (
    <div className="space-y-6">
      {[...Map.groupBy(products, (product) => product.category)].map(([category, items]) => (
        <section key={category} className="space-y-2">
          <h2 className="text-xl font-semibold tracking-tight">{category}</h2>
          <ul className={`${layout} ${styles.shopping}`}>
            {items.map((product) => {
              const href = `/shopping-list?restock=${product.id}`
              return (
                <li key={product.id}>
                  <ProductSummary name={product.name} status={product.status} dialogHref={href}>
                    {`${product.quantity} ${product.unit} left`}
                    {product.suggested_quantity != null &&
                      ` · Suggested purchase: ${product.suggested_quantity} ${product.unit}`}
                  </ProductSummary>
                  {controls(product)}
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={`Bought ${product.name}`}
                    className={styles.restock}
                    onClick={() => router.replace(href, { scroll: false })}
                  >
                    <Check size={18} aria-hidden />
                    Bought
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function InventoryRows({
  products,
  archived,
  layout,
  controls,
}: {
  controls: Controls
  products: Product[]
  archived: boolean
  layout: string
}) {
  return (
    <ul className={archived ? layout : layout + ' ' + styles.inventory}>
      {products.map((product) => (
        <li key={product.id} id={`product-${product.id}`} tabIndex={-1}>
          <ProductSummary
            name={product.name}
            status={product.status}
            dialogHref={archived ? undefined : `/inventory?edit=${product.id}`}
          >
            {product.category}
          </ProductSummary>
          {archived ? (
            <div className={styles.quantity}>
              {product.quantity} {product.unit}
            </div>
          ) : (
            controls(product)
          )}
          <Link
            href={`/inventory?stock=${product.id}`}
            aria-label={
              archived
                ? `View archived product ${product.name}`
                : `Manage stock for ${product.name}`
            }
            className={styles.stock}
          >
            <History size={17} aria-hidden />
            <span>{archived ? 'View' : 'Stock'}</span>
          </Link>
          {!archived && (
            <Link
              href={`/inventory?edit=${product.id}`}
              replace
              scroll={false}
              aria-haspopup="dialog"
              aria-label={`Edit ${product.name}`}
              className={styles.edit}
            >
              <Pencil size={18} aria-hidden />
            </Link>
          )}
        </li>
      ))}
    </ul>
  )
}

function ViewControls() {
  const [grid, setGrid] = useContext(ProductView)
  return (
    <div className={styles.views} role="group" aria-label="Product view">
      <button
        type="button"
        aria-label="Grid view"
        aria-pressed={grid}
        onClick={() => setGrid(true)}
      >
        <LayoutGrid size={19} aria-hidden />
      </button>
      <button
        type="button"
        aria-label="List view"
        aria-pressed={!grid}
        onClick={() => setGrid(false)}
      >
        <List size={19} aria-hidden />
      </button>
    </div>
  )
}

function StockControls({
  product,
  pending,
  projected,
  onStep,
}: {
  product: Product
  pending?: string
  projected?: string
  onStep?: (movement: StepMovement) => void
}) {
  return (
    <div className={styles.quantity}>
      <button
        type="button"
        aria-label={`Consume ${product.name}`}
        disabled={!onStep || Number(projected ?? product.quantity) === 0}
        onClick={() => onStep?.('consume')}
      >
        <Minus size={17} aria-hidden />
      </button>
      <div>
        <span>
          {product.quantity} {product.unit}
        </span>
        <small className={styles.pending} role="status" aria-label={product.name}>
          {pending}
        </small>
      </div>
      <button
        type="button"
        aria-label={`Restock ${product.name}`}
        disabled={!onStep}
        onClick={() => onStep?.('restock')}
      >
        <Plus size={17} aria-hidden />
      </button>
    </div>
  )
}

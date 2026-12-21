import { Archive, History, Pencil, Plus, ShoppingBasket } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import { ProductForm, type ProductSettings } from '@/src/features/products/product-form'
import { parseQuantity, stockUnits } from '@/src/features/products/stock-units'
import { ProductPicture } from '@/src/features/products/product-picture'
import { StockPanel } from '@/src/features/products/stock-panel'

import styles from './inventory.module.css'

const productSettings =
  'id, name, category_id, unit, unit_locked, min_quantity::text, target_quantity::text'
const productId = z.coerce.number().int().positive()

export default function InventoryPage({ searchParams }: PageProps<'/inventory'>) {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6">
          Loading inventory…
        </p>
      }
    >
      <VerifiedHousehold>
        <Inventory searchParams={searchParams} />
      </VerifiedHousehold>
    </Suspense>
  )
}

async function Inventory({ searchParams }: Pick<PageProps<'/inventory'>, 'searchParams'>) {
  const membership = await requireMembership()
  if (!membership) {
    return <p role="alert">Unable to load your inventory. Reload the page to try again.</p>
  }

  const params = await searchParams
  if (params.stock !== undefined || params.add === '1' || params.edit !== undefined) {
    return (
      <PantryPage section="inventory">
        <ProductDetails params={params} membership={membership} />
      </PantryPage>
    )
  }
  return <InventoryList archived={params.archived === '1'} membership={membership} />
}

type Membership = NonNullable<Awaited<ReturnType<typeof requireMembership>>>

async function ProductDetails({
  params,
  membership,
}: {
  params: Awaited<PageProps<'/inventory'>['searchParams']>
  membership: Membership
}) {
  const { supabase, householdId, actorId } = membership

  if (params.stock !== undefined) {
    const id = typeof params.stock === 'string' ? productId.safeParse(params.stock) : null
    const before = typeof params.before === 'string' ? productId.safeParse(params.before) : null
    if (!id?.success) {
      return (
        <>
          <Link href="/inventory" className="underline">
            Back to inventory
          </Link>
          <p role="alert">This product is unavailable.</p>
        </>
      )
    }
    return (
      <StockPanel
        actorId={actorId}
        householdId={householdId}
        productId={id.data}
        before={before?.data}
      />
    )
  }

  let product: ProductSettings | undefined

  if (params.edit !== undefined) {
    const id = typeof params.edit === 'string' ? productId.safeParse(params.edit) : null
    const { data, error } = id?.success
      ? await supabase
          .from('products')
          .select(productSettings)
          .eq('house_id', householdId)
          .eq('id', id.data)
          .is('archived_at', null)
          .maybeSingle()
      : { data: null, error: null }

    if (error || !data) {
      return (
        <>
          <p role="alert">This product is unavailable.</p>
          <Link href="/inventory" className="underline">
            Back to inventory
          </Link>
        </>
      )
    }

    product = data
  }

  const { data: categories, error: categoryError } = await supabase
    .from('categories')
    .select('id, name')
    .order('name')

  if (categoryError) {
    return <p role="alert">Unable to load categories. Reload the page to try again.</p>
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">{product ? 'Edit product' : 'Add product'}</h1>
      <ProductForm
        key={product?.id ?? 'new'}
        householdId={householdId}
        actorId={actorId}
        categories={categories}
        product={product}
      />
    </>
  )
}

const statusLabels = {
  available: 'In stock',
  low: 'Running low',
  empty: 'Out of stock',
}

function stockStatus(product: {
  quantity: string
  min_quantity: string | null
  unit: string
}): keyof typeof statusLabels {
  const unit = stockUnits.find((unit) => unit === product.unit)
  if (!unit) throw new Error('Unsupported stock unit')
  const quantity = parseQuantity(product.quantity, unit)!
  if (quantity.thousandths === BigInt(0)) return 'empty'
  const minimum = parseQuantity(product.min_quantity, unit)
  return minimum && quantity.thousandths <= minimum.thousandths ? 'low' : 'available'
}

async function InventoryList({
  archived,
  membership,
}: {
  archived: boolean
  membership: Membership
}) {
  const { supabase, householdId } = membership
  const products = []
  const pageSize = 1000
  let afterId: number | undefined

  for (;;) {
    const batch = supabase
      .from('products')
      .select('id, name, unit, quantity::text, min_quantity::text, categories(name)')
      .eq('house_id', householdId)
      .order('id')
      .limit(pageSize)

    const visibility = archived
      ? batch.not('archived_at', 'is', null)
      : batch.is('archived_at', null)
    const { data, error } = await (afterId === undefined
      ? visibility
      : visibility.gt('id', afterId))

    if (error) {
      return (
        <PantryPage section="inventory">
          <p role="alert">Unable to load products. Reload the page to try again.</p>
        </PantryPage>
      )
    }

    const lastProduct = data.at(-1)

    if (!lastProduct) {
      break
    }

    products.push(
      ...data.map((product) => ({ ...product, status: archived ? null : stockStatus(product) })),
    )
    afterId = lastProduct.id
  }

  products.sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id)

  const restock = archived
    ? undefined
    : products.filter((product) => product.status !== 'available').length
  return (
    <PantryPage section="inventory" shoppingCount={restock}>
      <PantryHero
        title={archived ? 'Archived products' : 'Kitchen inventory'}
        count={products.length}
        restock={restock}
      >
        {!archived && (
          <Link href="/inventory?add=1">
            <Plus size={21} aria-hidden /> Add product
          </Link>
        )}
      </PantryHero>
      <Link href={archived ? '/inventory' : '/inventory?archived=1'} className={styles.archive}>
        <Archive size={17} aria-hidden />
        {archived ? 'Active inventory' : 'Archived products'}
      </Link>
      {products.length === 0 ? (
        <div className={styles.empty}>
          <ShoppingBasket size={34} aria-hidden />
          <p>{archived ? 'No archived products.' : 'Your inventory is empty.'}</p>
        </div>
      ) : (
        <ul className={styles.rows}>
          {products.map((product) => (
            <li key={product.id}>
              <span className={styles.picture}>
                <ProductPicture name={product.name} />
              </span>
              <div className={styles.details}>
                <strong>{product.name}</strong>
                <span>{product.categories?.name}</span>
              </div>
              {product.status && (
                <span className={styles.badge} data-status={product.status}>
                  {statusLabels[product.status]}
                </span>
              )}
              <span className={styles.quantity}>
                {product.quantity} {product.unit}
              </span>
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
                  aria-label={`Edit ${product.name}`}
                  className={styles.edit}
                >
                  <Pencil size={18} aria-hidden />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </PantryPage>
  )
}

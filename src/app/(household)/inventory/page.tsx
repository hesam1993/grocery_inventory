import { Plus } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { PantryHero } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import { ProductForm, type ProductSettings } from '@/src/features/products/product-form'
import { StockPanel } from '@/src/features/products/stock-panel'

const productSettings =
  'id, name, category_id, unit, unit_locked, min_quantity::text, target_quantity::text'
const productId = z.coerce.number().int().positive()

export default function InventoryPage({ searchParams }: PageProps<'/inventory'>) {
  return (
    <Suspense fallback={<p className="p-6">Loading inventory…</p>}>
      <VerifiedHousehold section="inventory">
        <main className="mx-auto max-w-lg space-y-4 p-6">
          <Inventory searchParams={searchParams} />
        </main>
      </VerifiedHousehold>
    </Suspense>
  )
}

async function Inventory({ searchParams }: Pick<PageProps<'/inventory'>, 'searchParams'>) {
  const membership = await requireMembership()
  if (!membership) {
    return <p role="alert">Unable to load your inventory. Reload the page to try again.</p>
  }

  const { supabase, householdId, actorId } = membership
  const params = await searchParams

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

  if (params.add === '1' || params.edit !== undefined) {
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

  const archived = params.archived === '1'
  const products = []
  const pageSize = 1000
  let afterId: number | undefined

  for (;;) {
    const batch = supabase
      .from('products')
      .select('id, name, unit, quantity::text, categories(name)')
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
      return <p role="alert">Unable to load products. Reload the page to try again.</p>
    }

    const lastProduct = data.at(-1)

    if (!lastProduct) {
      break
    }

    products.push(...data)
    afterId = lastProduct.id
  }

  products.sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id)

  return (
    <>
      <PantryHero title={archived ? 'Archived products' : 'Kitchen inventory'}>
        <p>{products.length} {products.length === 1 ? 'product' : 'products'}</p>
        {!archived && (
          <Link href="/inventory?add=1">
            <Plus size={21} aria-hidden /> Add product
          </Link>
        )}
      </PantryHero>
      <Link
        href={archived ? '/inventory' : '/inventory?archived=1'}
        className="inline-block underline"
      >
        {archived ? 'Active inventory' : 'Archived products'}
      </Link>
      {products.length === 0 ? (
        <p>{archived ? 'No archived products.' : 'Your inventory is empty.'}</p>
      ) : (
        <ul className="divide-y border-y">
          {products.map((product) => (
            <li key={product.id} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="font-medium">{product.name}</p>
                <p className="text-sm">{product.categories?.name}</p>
              </div>
              <div className="flex items-center gap-3">
                <p>
                  {product.quantity} {product.unit}
                </p>
                <Link
                  href={`/inventory?stock=${product.id}`}
                  aria-label={
                    archived
                      ? `View archived product ${product.name}`
                      : `Manage stock for ${product.name}`
                  }
                  className="underline"
                >
                  {archived ? 'View' : 'Stock'}
                </Link>
                {!archived && (
                  <Link
                    href={`/inventory?edit=${product.id}`}
                    aria-label={`Edit ${product.name}`}
                    className="underline"
                  >
                    Edit
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

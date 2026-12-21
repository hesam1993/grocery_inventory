import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { shoppingListSignInPath } from '@/src/features/auth/login-destination'
import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import { StockForm } from '@/src/features/products/stock-form'
import type { Database } from '@/src/types/database.types'

const productId = z.coerce.number().int().positive()

export default function ShoppingListPage({ searchParams }: PageProps<'/shopping-list'>) {
  return (
    <Suspense fallback={<p className="p-6">Loading shopping list…</p>}>
      <VerifiedHousehold loginPath={shoppingListSignInPath}>
        <ShoppingList searchParams={searchParams} />
      </VerifiedHousehold>
    </Suspense>
  )
}

function ShoppingListError() {
  return (
    <PantryPage section="shopping-list">
      <p role="alert">Unable to load your shopping list. Reload the page to try again.</p>
    </PantryPage>
  )
}

async function ShoppingList({ searchParams }: Pick<PageProps<'/shopping-list'>, 'searchParams'>) {
  const membership = await requireMembership()
  if (!membership) {
    return <ShoppingListError />
  }
  const { supabase, householdId, actorId } = membership
  const { restock } = await searchParams

  if (restock !== undefined) {
    const id = typeof restock === 'string' ? productId.safeParse(restock) : null
    const { data: product, error } = id?.success
      ? await supabase
          .from('products')
          .select('id, name, unit, quantity::text, stock_version::text')
          .eq('house_id', householdId)
          .eq('id', id.data)
          .is('archived_at', null)
          .maybeSingle()
      : { data: null, error: null }

    return (
      <PantryPage section="shopping-list">
        <Link href="/shopping-list" className="block underline">
          Back to shopping list
        </Link>
        {error || !product ? (
          <p role="alert">This product is unavailable.</p>
        ) : (
          <>
            <h1 className="text-2xl font-semibold">Restock {product.name}</h1>
            <p>
              In stock: {product.quantity} {product.unit}
            </p>
            <StockForm
              key={product.id}
              householdId={householdId}
              actorId={actorId}
              productId={product.id}
              unit={product.unit}
              version={product.stock_version}
              restockOnly
            />
          </>
        )}
      </PantryPage>
    )
  }

  const products: Database['public']['Views']['shopping_list']['Row'][] = []
  let afterId = 0

  for (;;) {
    const { data, error } = await supabase
      .from('shopping_list')
      .select('*')
      .eq('house_id', householdId)
      .gt('id', afterId)
      .order('id')
      .limit(1000)

    if (error) {
      return <ShoppingListError />
    }

    const lastProduct = data.at(-1)
    if (!lastProduct) break

    products.push(...data)
    afterId = lastProduct.id
  }

  products.sort(
    (left, right) =>
      left.category.localeCompare(right.category) ||
      left.name.localeCompare(right.name) ||
      left.id - right.id,
  )
  const categories = Map.groupBy(products, (product) => product.category)

  return (
    <PantryPage section="shopping-list" shoppingCount={products.length}>
      <PantryHero title="Shopping list" count={products.length}>
        <Link href="/inventory">View inventory</Link>
      </PantryHero>
      {products.length === 0 && <p>Your shopping list is empty.</p>}
      {[...categories].map(([category, items]) => (
        <section key={category} className="space-y-2">
          <h2 className="text-lg font-semibold">{category}</h2>
          <ul className="divide-y border-y">
            {items.map((product) => (
              <li key={product.id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="font-medium">{product.name}</p>
                  {product.suggested_quantity === null ? (
                    <p className="text-sm">Out of stock</p>
                  ) : (
                    <p className="text-sm">
                      {`Suggested purchase: ${product.suggested_quantity} ${product.unit}`}
                    </p>
                  )}
                </div>
                <Link
                  href={`/shopping-list?restock=${product.id}`}
                  aria-label={`Restock ${product.name}`}
                  className="underline"
                >
                  Restock
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </PantryPage>
  )
}

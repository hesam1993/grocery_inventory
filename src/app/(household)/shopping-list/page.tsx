import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { shoppingListSignInPath } from '@/src/features/auth/login-destination'
import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import { ProductList } from '@/src/features/products/product-list'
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

  type ListItem = Omit<Database['public']['Views']['shopping_list']['Row'], 'house_id' | 'quantity'>
  const products: (ListItem & { quantity: string; status: 'empty' | 'low' })[] = []
  let afterId = 0

  for (;;) {
    const { data, error } = await supabase
      .from('shopping_list')
      .select('id, name, category, quantity, unit, suggested_quantity')
      .eq('house_id', householdId)
      .gt('id', afterId)
      .order('id')
      .limit(1000)

    if (error) {
      return <ShoppingListError />
    }

    const lastProduct = data.at(-1)
    if (!lastProduct) break

    for (const product of data) {
      // The view returns trim_scale(quantity) as text. Positive entries are at or below minimum.
      if (product.quantity === null) return <ShoppingListError />
      products.push({
        ...product,
        quantity: product.quantity,
        status: product.quantity === '0' ? 'empty' : 'low',
      })
    }
    afterId = lastProduct.id
  }

  products.sort(
    (left, right) =>
      left.category.localeCompare(right.category) ||
      left.name.localeCompare(right.name) ||
      left.id - right.id,
  )
  const emptyCount = products.filter((product) => product.status === 'empty').length

  const id = typeof restock === 'string' ? productId.safeParse(restock) : null
  const selected = id?.success ? products.find((item) => item.id === id.data) : undefined
  // Direct links still work for active products that have since left the list.
  const product = id?.success
    ? (
        await supabase
          .from('products')
          .select('id, name, unit, quantity::text, stock_version::text')
          .eq('house_id', householdId)
          .eq('id', id.data)
          .is('archived_at', null)
          .maybeSingle()
      ).data
    : null

  return (
    <PantryPage section="shopping-list" shoppingCount={products.length}>
      <PantryHero
        title="Shopping list"
        count={products.length}
        summary={`${emptyCount} out of stock · ${products.length - emptyCount} running low`}
      >
        <Link href="/inventory">View inventory</Link>
      </PantryHero>
      <ProductList section="shopping" products={products} />
      {restock !== undefined &&
        (product ? (
          <StockForm
            key={product.id}
            householdId={householdId}
            actorId={actorId}
            productId={product.id}
            unit={product.unit}
            version={product.stock_version}
            purchase={{
              name: product.name,
              quantity: product.quantity,
              suggested: selected?.suggested_quantity,
            }}
          />
        ) : (
          <p role="alert">
            This product is unavailable.{' '}
            <Link className="underline" href="/shopping-list">
              Back to shopping list
            </Link>
          </p>
        ))}
    </PantryPage>
  )
}

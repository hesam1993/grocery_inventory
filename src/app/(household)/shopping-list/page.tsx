import { Plus, ShoppingBasket } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { shoppingListSignInPath } from '@/src/features/auth/login-destination'
import { PantryHero, PantryPage } from '@/src/features/households/components/pantry-header'
import { VerifiedHousehold } from '@/src/features/households/components/verified-household'
import { requireMembership } from '@/src/features/households/require-membership'
import styles from '@/src/features/products/product-list.module.css'
import { ProductSummary } from '@/src/features/products/product-summary'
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

  type ListItem = Database['public']['Views']['shopping_list']['Row']
  const products: (ListItem & { status: 'empty' | 'low' })[] = []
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

    for (const product of data) {
      // The view returns trim_scale(quantity) as text. Positive entries are at or below minimum.
      if (product.quantity === null) return <ShoppingListError />
      products.push({ ...product, status: product.quantity === '0' ? 'empty' : 'low' })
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
  const categories = Map.groupBy(products, (product) => product.category)

  return (
    <PantryPage section="shopping-list" shoppingCount={products.length}>
      <PantryHero
        title="Shopping list"
        count={products.length}
        summary={`${emptyCount} out of stock · ${products.length - emptyCount} running low`}
      >
        <Link href="/inventory">View inventory</Link>
      </PantryHero>
      {products.length === 0 && (
        <div className={styles.empty}>
          <ShoppingBasket size={34} aria-hidden />
          <h2 className="text-xl font-semibold">All stocked up</h2>
        </div>
      )}
      <div className="space-y-6">
        {[...categories].map(([category, items]) => (
          <section key={category} className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">{category}</h2>
            <ul className={`${styles.rows} ${styles.shopping}`}>
              {items.map((product) => (
                <li key={product.id}>
                  <ProductSummary name={product.name} status={product.status}>
                    {`${product.quantity} ${product.unit} left`}
                    {product.suggested_quantity !== null &&
                      ` · Suggested purchase: ${product.suggested_quantity} ${product.unit}`}
                  </ProductSummary>
                  <Link
                    href={`/shopping-list?restock=${product.id}`}
                    aria-label={`Restock ${product.name}`}
                    className={styles.restock}
                  >
                    <Plus size={17} aria-hidden />
                    Restock
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PantryPage>
  )
}

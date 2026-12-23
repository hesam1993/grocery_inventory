// The shopping_list view returns trim_scale(quantity) as text. Every positive entry is low.
export function shoppingItems<T extends { quantity: string | null }>(rows: T[]) {
  const items = []
  for (const row of rows) {
    if (row.quantity === null) return null
    const status: 'empty' | 'low' = row.quantity === '0' ? 'empty' : 'low'
    items.push({ ...row, quantity: row.quantity, status })
  }
  return items
}

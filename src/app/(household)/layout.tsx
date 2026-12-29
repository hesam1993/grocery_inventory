'use client'

import { useState, type ReactNode } from 'react'

import { PantryNavigation } from '@/src/features/households/components/pantry-navigation'
import { ProductView } from '@/src/features/products/product-view'

export default function HouseholdLayout({ children }: { children: ReactNode }) {
  const view = useState(false)
  return (
    <ProductView value={view}>
      <PantryNavigation>{children}</PantryNavigation>
    </ProductView>
  )
}

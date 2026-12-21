import type { ReactNode } from 'react'

import styles from './product-list.module.css'
import { ProductPicture } from './product-picture'

export const statusLabels = {
  available: 'In stock',
  low: 'Running low',
  empty: 'Out of stock',
}

export type StockStatus = keyof typeof statusLabels

export function ProductSummary({
  name,
  status,
  children,
}: {
  name: string
  status: StockStatus | null
  children: ReactNode
}) {
  return (
    <>
      <span className={styles.picture}>
        <ProductPicture name={name} />
      </span>
      <div className={styles.details}>
        <strong>{name}</strong>
        <span>{children}</span>
      </div>
      {status && (
        <span className={styles.badge} data-status={status}>
          {statusLabels[status]}
        </span>
      )}
    </>
  )
}

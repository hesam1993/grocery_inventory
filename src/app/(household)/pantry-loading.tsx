import { ShoppingBasket } from 'lucide-react'

import { LoadingBar } from '@/src/features/households/components/pantry-navigation'
import type { PantrySection } from '@/src/features/households/components/pantry-header'
import pantry from '@/src/features/households/components/pantry.module.css'
import styles from './pantry-loading.module.css'

const messages = {
  dashboard: 'Loading your dashboard…',
  inventory: 'Loading inventory…',
  'shopping-list': 'Loading shopping list…',
  activity: 'Loading activity…',
}

export function PantryLoading({ section }: { section: PantrySection }) {
  const products = section === 'inventory' || section === 'shopping-list'

  return (
    <div className={pantry.pantry}>
      <LoadingBar section={section}>
        <div className={pantry.bar} aria-hidden="true">
          <div className={pantry.inner}>
            <div className={pantry.brand}>
              <ShoppingBasket size={34} strokeWidth={2.4} /> My Pantry
            </div>
            <div className={styles.links}>
              <span />
              <span />
              <span />
            </div>
            <div className={styles.avatar} />
          </div>
        </div>
      </LoadingBar>
      <div className={styles.content}>
        <div className={pantry.hero}>
          <p role="status" className={styles.message}>
            {messages[section]}
          </p>
          <div aria-hidden="true" className={styles.summary} />
        </div>
        <div aria-hidden="true" className={styles[section]}>
          {products && <div className={styles.filters} />}
          {section === 'inventory' && <div className={styles.options} />}
          <div className={styles.panel}>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className={styles.row}>
                <span />
              </div>
            ))}
          </div>
          {section === 'dashboard' && <div className={styles.sidebar} />}
        </div>
      </div>
    </div>
  )
}

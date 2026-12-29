'use client'

import { ShoppingBasket } from 'lucide-react'
import Link from 'next/link'
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { HouseholdVisible, RecheckOnArrival } from './household-view'
import type { PantrySection } from './pantry-header'
import styles from './pantry.module.css'

type Bar =
  { current: PantrySection; total: number | null; controls: ReactNode } | { pending: PantrySection }

const SetBar = createContext<(bar: Bar | null) => void>(() => {})
const Started = createContext(false)

export function PantryNavigation({ children }: { children: ReactNode }) {
  // undefined until the first verified header hydrates. null clears a departing
  // page's private data, including when React hides it for history navigation.
  const recheckRef = useRef(false)
  const [bar, setBar] = useState<Bar | null>()
  return (
    <SetBar value={setBar}>
      <Started value={bar !== undefined}>
        {bar && <Navigation bar={bar} />}
        <RecheckOnArrival value={recheckRef}>{children}</RecheckOnArrival>
      </Started>
    </SetBar>
  )
}

export function VerifiedBar({
  section,
  total,
  children,
}: {
  section: PantrySection
  total: number | null
  children: ReactNode
}) {
  const started = useContext(Started)
  const setBar = useContext(SetBar)
  const visible = useContext(HouseholdVisible)
  useLayoutEffect(() => {
    if (!visible) return
    setBar({ current: section, total, controls: children })
    return () => setBar(null)
  }, [setBar, section, total, children, visible])

  // Direct documents include real links even before JavaScript is available.
  return started || !visible ? null : (
    <Navigation bar={{ current: section, total, controls: children }} />
  )
}

export function LoadingBar({ section, children }: { section: PantrySection; children: ReactNode }) {
  const started = useContext(Started)
  const setBar = useContext(SetBar)
  useLayoutEffect(() => {
    if (!started) return
    setBar({ pending: section })
    return () => setBar(null)
  }, [setBar, started, section])

  // There is no mounted HouseholdView to handle these events while suspended.
  const recheckRef = useContext(RecheckOnArrival)
  useLayoutEffect(() => {
    function invalidate() {
      if (recheckRef) recheckRef.current = true
    }
    window.addEventListener('focus', invalidate)
    window.addEventListener('online', invalidate)
    document.addEventListener('visibilitychange', invalidate)
    return () => {
      window.removeEventListener('focus', invalidate)
      window.removeEventListener('online', invalidate)
      document.removeEventListener('visibilitychange', invalidate)
    }
  }, [recheckRef])
  return started ? null : children
}

function Navigation({ bar }: { bar: Bar }) {
  const total = 'total' in bar ? bar.total : null
  function state(section: PantrySection) {
    return {
      'aria-current': 'current' in bar && bar.current === section ? ('page' as const) : undefined,
      'aria-busy': 'pending' in bar && bar.pending === section ? true : undefined,
    }
  }

  return (
    <header className={`${styles.pantry} ${styles.bar}`}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand} {...state('dashboard')}>
          <ShoppingBasket size={34} strokeWidth={2.4} aria-hidden />
          My Pantry
        </Link>
        <nav aria-label="Household">
          <Link href="/inventory" {...state('inventory')}>
            Inventory
          </Link>
          <Link
            href="/shopping-list"
            {...state('shopping-list')}
            aria-label={
              total === null ? 'Shopping list, count unavailable' : `Shopping list (${total})`
            }
          >
            Shopping list <span>{total ?? '–'}</span>
          </Link>
          <Link href="/activity" {...state('activity')}>
            Activity
          </Link>
        </nav>
        {'controls' in bar ? bar.controls : <div aria-hidden className={styles.pendingHouse} />}
      </div>
    </header>
  )
}

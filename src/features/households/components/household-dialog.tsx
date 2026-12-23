'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'

import { PantryDialog } from './pantry-dialog'
import styles from './pantry.module.css'

export function HouseholdDialog({
  name,
  trigger,
  children,
}: {
  name: string
  trigger: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={styles.house}
        aria-label={`Household settings, ${name}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {trigger}
      </button>
      {open && (
        <PantryDialog
          title="Household"
          headingId="household-heading"
          dismiss={() => setOpen(false)}
        >
          <div
            className={`${styles.settings} space-y-4 wrap-anywhere`}
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest('a')) setOpen(false)
            }}
          >
            {children}
            <Link href="/" className="inline-flex min-h-11 items-center underline">
              Household dashboard and account
            </Link>
          </div>
        </PantryDialog>
      )}
    </>
  )
}

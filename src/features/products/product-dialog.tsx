'use client'

import { X } from 'lucide-react'
import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'

import { HouseholdVisible } from '../households/components/household-view'
import styles from './product-dialog.module.css'

export function ProductDialog({
  title,
  pending,
  dismiss,
  children,
}: {
  title: string
  pending: boolean
  dismiss: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const visible = useContext(HouseholdVisible)
  useLayoutEffect(() => {
    const modal = dialog.current
    if (!visible || !modal) return
    if (!opener.current && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
    modal.showModal()
    modal.querySelector<HTMLInputElement>('input:not([type="hidden"])')?.focus()
    return () => {
      modal.close()
      opener.current?.focus({ preventScroll: true })
    }
  }, [visible])

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="product-heading"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 id="product-heading" className="text-2xl font-semibold">
          {title}
        </h2>
        <button
          type="button"
          aria-label="Close"
          disabled={pending}
          onClick={dismiss}
          className="grid place-items-center"
        >
          <X aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  )
}

'use client'

import { RotateCcw, X } from 'lucide-react'
import { useState, useTransition } from 'react'

import type { Database } from '@/src/types/database.types'
import { resolvePantryAction } from './actions'
import styles from './product-list.module.css'

type Action = Database['public']['Functions']['latest_pantry_action']['Returns'][number]
type Operation = 'undo' | 'dismiss'

function confirmation(action: Action) {
  const { product_name: name, new_quantity: quantity, old_quantity: previous, unit } = action
  if (action.status === 'undone') return `Undid change to ${name}.`
  if (action.status === 'stale')
    return `Couldn’t undo. ${name} changed again. Review the latest values.`
  if (action.kind === 'add') return `Added ${name} · ${quantity} ${unit}`
  if (action.kind === 'edit' && previous === quantity) return `Updated ${name}.`
  return `${action.kind === 'edit' ? 'Updated ' : ''}${name} · ${previous} → ${quantity} ${unit}`
}

export function PantryFeedback({
  householdId,
  action,
}: {
  householdId: number
  action: Action | null
}) {
  const [pending, start] = useTransition()
  const [failure, setFailure] = useState<{
    token: string
    operation: Operation
    unavailable: boolean
  }>()
  const retry = failure?.token === action?.token ? failure?.operation : undefined

  function resolve(token: string, operation: Operation) {
    start(async () => {
      const result = await resolvePantryAction(householdId, token, operation).catch(
        () => 'unconfirmed',
      )
      setFailure(
        result === 'unavailable' || result === 'unconfirmed'
          ? { token, operation, unavailable: result === 'unavailable' }
          : undefined,
      )
    })
  }

  return (
    <div aria-live="polite" aria-atomic="true">
      {failure?.unavailable ? (
        <div className={styles.notice}>
          <span>
            This action is no longer available for your sign-in. Only your latest change can be
            undone.
          </span>
          <button type="button" aria-label="Dismiss" onClick={() => setFailure(undefined)}>
            <X size={18} aria-hidden />
          </button>
        </div>
      ) : (
        action && (
          <div className={styles.notice}>
            <span>
              {retry ? 'Could not confirm the request. Try again.' : confirmation(action)}
            </span>
            {action.status === 'ready' && (
              <button
                type="button"
                disabled={pending}
                onClick={() => resolve(action.token, 'undo')}
              >
                <RotateCcw size={16} aria-hidden />
                {retry === 'undo' ? 'Retry Undo' : 'Undo'}
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              aria-label="Dismiss"
              onClick={() => resolve(action.token, 'dismiss')}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        )
      )}
    </div>
  )
}

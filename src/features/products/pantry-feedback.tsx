'use client'

import { RotateCcw, X } from 'lucide-react'
import { useState, useTransition } from 'react'

import type { Database } from '@/src/types/database.types'
import { resolvePantryAction, type PantryOperation } from './actions'
import styles from './product-list.module.css'

type Action = Database['public']['Functions']['latest_pantry_action']['Returns'][number]

function confirmation(action: Action) {
  const { product_name: name, new_quantity: quantity, old_quantity: previous, unit } = action
  if (action.status === 'unchanged') return `No changes to ${name}.`
  if (action.status === 'undone') return `Undid change to ${name}.`
  if (action.status === 'stale')
    return `Couldn’t undo. ${name} changed again. Review the latest values.`
  if (action.kind === 'add') return `Added ${name} · ${quantity} ${unit}`
  if (action.kind === 'edit' && previous === quantity) {
    const details = [action.previous_name ? `Renamed ${action.previous_name} to ${name}` : name]
    if (action.previous_unit) details.push(`Unit ${action.previous_unit} → ${unit}`)
    if (action.category) details.push(`Category ${action.category}`)
    if (action.thresholds_changed) {
      if (action.minimum == null) details.push('Removed minimum and target')
      else details.push(`Minimum ${action.minimum} ${unit}`, `Target ${action.target} ${unit}`)
    }
    return details.join(' · ')
  }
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
    operation: PantryOperation
    unavailable: boolean
  }>()
  const retry =
    failure?.token === action?.token && !failure?.unavailable ? failure?.operation : undefined
  const unavailable = failure?.unavailable && (!action || failure.token === action.token)

  function resolve(token: string, operation: PantryOperation) {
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
      {unavailable ? (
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

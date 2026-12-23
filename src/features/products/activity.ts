import type { Database } from '@/src/types/database.types'

export type Entry = Database['public']['Functions']['household_activity']['Returns'][number]

const labels = new Map([
  ['added', 'Added'],
  ['undo', 'Undid stock change for'],
  ['undo_add', 'Undid addition of'],
  ['undo_edit', 'Undid edit to'],
  ['edit', 'Edited'],
  ['archive', 'Archived'],
  ['restore', 'Restored'],
  ['consume', 'Consumed'],
  ['restock', 'Restocked'],
  ['correction', 'Corrected count for'],
])
export const dateTime = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
})

export function activityTitle(entry: Entry) {
  return entry.previous_name
    ? `${entry.kind === 'undo_edit' ? 'Undid rename of' : 'Renamed'} ${entry.previous_name} to ${entry.product_name}`
    : `${labels.get(entry.kind) ?? entry.kind} ${entry.product_name}`
}

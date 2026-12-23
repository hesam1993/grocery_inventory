'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { getHouseholdAccess } from '@/src/features/households/access'

const rowId = z.coerce.number().int().positive()

export async function saveReminderTimeZone(_previous: string, formData: FormData) {
  const membershipId = rowId.safeParse(formData.get('membershipId'))
  const timeZone = z.string().trim().min(1).max(100).safeParse(formData.get('timeZone'))
  if (!timeZone.success) return 'Enter a time zone such as Europe/Rome.'

  const access = await getHouseholdAccess()
  if (
    access.status !== 'verified' ||
    access.membership?.role !== 'owner' ||
    access.membership.id !== membershipId.data
  ) {
    return 'Only a current household owner can set the time zone.'
  }

  const { data } = await access.supabase.rpc('set_reminder_time_zone', {
    p_membership_id: access.membership.id,
    p_time_zone: timeZone.data,
  })
  if (data === 'invalid_time_zone') return 'Enter a valid time zone such as Europe/Rome.'
  if (data !== 'saved') return 'Unable to save the time zone. Try again.'

  revalidatePath('/')
  return 'Time zone saved.'
}

export async function saveReminderConsent(_previous: string, formData: FormData) {
  const membershipId = rowId.safeParse(formData.get('membershipId'))
  const enabled = z.enum(['yes', 'no']).safeParse(formData.get('enabled'))
  const access = await getHouseholdAccess()
  if (
    !enabled.success ||
    access.status !== 'verified' ||
    !access.membership ||
    access.membership.id !== membershipId.data
  ) {
    return 'Unable to update reminders. Reload the page and try again.'
  }

  const { data } = await access.supabase.rpc('set_reminder_consent', {
    p_membership_id: access.membership.id,
    p_enabled: enabled.data === 'yes',
  })
  if (data === 'time_zone_required') return 'A household owner needs to confirm the time zone.'
  if (data === 'email_required') return 'Verify your email address to turn on reminders.'
  if (data !== 'saved') return 'Unable to update reminders. Try again.'

  revalidatePath('/(household)', 'layout')
  return enabled.data === 'yes' ? 'Email reminders turned on.' : 'Email reminders turned off.'
}

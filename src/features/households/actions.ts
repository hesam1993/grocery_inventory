'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

const householdName = z.string().trim().min(1).max(100)
const householdNameError = 'Enter a household name between 1 and 100 characters.'
const rowId = z.coerce.number().int().positive()
const membershipChange = z.enum(['promote', 'remove', 'leave', 'step_down'])

type SettingsState = { message?: string; error?: boolean }
type RenameState = SettingsState & { name?: string }

export async function createHousehold(
  _previousMessage: string,
  formData: FormData,
): Promise<string> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const name = householdName.safeParse(formData.get('name'))

  if (!name.success) {
    return householdNameError
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('create_household', { p_name: name.data })

  if (error?.code === '42501') {
    return 'Verify your email before creating a household.'
  }

  if (error && error.code !== '23505') {
    return 'Unable to create your household. Please try again.'
  }

  revalidatePath('/')
  redirect('/')
}

export async function renameHousehold(
  _state: RenameState,
  formData: FormData,
): Promise<RenameState> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const submittedName = formData.get('name')
  const name = householdName.safeParse(submittedName)
  const id = rowId.safeParse(formData.get('householdId'))

  if (!name.success) {
    return {
      error: true,
      message: householdNameError,
      name: typeof submittedName === 'string' ? submittedName : undefined,
    }
  }

  if (!id.success) {
    return { error: true, message: 'This household is unavailable.' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('households')
    .update({ name: name.data })
    .eq('id', id.data)
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return {
      error: true,
      message: 'Unable to rename this household. Check that you are an owner and try again.',
      name: name.data,
    }
  }

  revalidatePath('/(household)', 'layout')
  return { message: 'Household name updated.' }
}

export async function changeMembership(
  _state: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const id = rowId.safeParse(formData.get('membershipId'))
  const change = membershipChange.safeParse(formData.get('change'))

  if (!id.success || !change.success) {
    return { error: true, message: 'This membership action is unavailable.' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('change_household_membership', {
    p_membership_id: id.data,
    p_change: change.data,
  })

  if (data === 'last_owner') {
    return { error: true, message: 'Promote another member to Owner before stepping down or leaving.' }
  }

  if (data === 'not_allowed') {
    revalidatePath('/')
    return { error: true, message: 'You cannot make that membership change.' }
  }

  if (error || data !== 'changed') {
    return { error: true, message: 'Unable to update this membership. Please try again.' }
  }

  revalidatePath('/')

  if (change.data === 'leave') {
    redirect('/')
  }

  const messages = {
    promote: 'Member promoted to Owner.',
    remove: 'Member removed from the household.',
    step_down: 'You stepped down to Member.',
  }
  return { message: messages[change.data] }
}

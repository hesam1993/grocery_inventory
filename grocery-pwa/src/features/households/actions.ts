'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

const householdName = z.string().trim().min(1).max(100)

export async function createHousehold(
  _previousMessage: string,
  formData: FormData,
): Promise<string> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const name = householdName.safeParse(formData.get('name'))

  if (!name.success) {
    return 'Enter a household name between 1 and 100 characters.'
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('create_household', { p_name: name.data })

  if (error?.code === '42501') {
    return 'Verify your email before creating a household.'
  }

  if (error && error.code !== '23505') {
    return 'Unable to create your household. Please try again.'
  }

  redirect('/')
}

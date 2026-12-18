'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

import { authPath, getInvitationToken } from './invitation-links'

const unavailableMessage = 'This invitation is unavailable. Ask a household owner for a new invitation.'

export async function createInvitation(): Promise<{
  invitation?: { id: string; token: string }
  message?: string
}> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('create_household_invitation').single()

  if (error || !data) {
    return { message: 'Unable to create an invitation. Please try again.' }
  }

  revalidatePath('/')
  return { invitation: data }
}

export async function revokeInvitation(_message: string, formData: FormData) {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const invitation = z.uuid().safeParse(formData.get('id'))

  if (!invitation.success) {
    return 'This invitation is unavailable.'
  }

  const supabase = await createClient()
  const { data: revoked, error } = await supabase.rpc('revoke_household_invitation', {
    p_invitation_id: invitation.data,
  })

  if (error) {
    return 'Unable to revoke the invitation. Please try again.'
  }

  revalidatePath('/')
  return revoked ? 'Invitation revoked.' : 'This invitation is no longer active.'
}

export async function redeemInvitation(_message: string, formData: FormData) {
  const token = getInvitationToken(formData.get('token'))

  if (!token) {
    return unavailableMessage
  }

  if (!(await getVerifiedClaims())) {
    redirect(authPath('/login', token))
  }

  const supabase = await createClient()
  const { data: result, error } = await supabase.rpc('redeem_household_invitation', { p_token: token })

  if (error?.code === '42501') {
    return 'Verify your email before joining a household.'
  }

  if (result === 'unavailable') {
    return unavailableMessage
  }

  if (result === 'already_member') {
    return 'Leave your current household before joining another. This invitation is still available.'
  }

  if (error || result !== 'joined') {
    return 'Unable to join the household. Please try again.'
  }

  revalidatePath('/')
  redirect('/')
}

import { NextResponse } from 'next/server'
import { z } from 'zod'

import { createAuthClient } from '@/src/lib/supabase/auth-only'

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null)
  const token = z.uuid().safeParse(formData?.get('token'))
  const destination = new URL('/reminders/unsubscribe', request.url)

  if (token.success) {
    const { error } = await createAuthClient().rpc('unsubscribe_reminder_digest', {
      p_consent_id: token.data,
    })
    if (error) {
      destination.searchParams.set('token', token.data)
      destination.searchParams.set('retry', '1')
    } else {
      destination.searchParams.set('done', '1')
    }
  }

  const response = NextResponse.redirect(destination, 303)
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}

import type { NextRequest } from 'next/server'

import { invitationFromConfirmation, invitationPath } from '@/src/features/households/invitation-links'
import { createClient } from '@/src/lib/supabase/server'

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash')
  const type = request.nextUrl.searchParams.get('type')
  let destination = '/auth/confirm/error'

  if (tokenHash && type === 'email') {
    const supabase = await createClient()

    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'email',
    })

    if (!error) {
      const invitation = invitationFromConfirmation(request.nextUrl.searchParams.get('redirect_to'))
      destination = invitation ? invitationPath(invitation) : '/'
    }
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: destination,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

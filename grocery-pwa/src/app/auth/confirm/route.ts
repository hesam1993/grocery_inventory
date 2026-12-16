import { NextResponse, type NextRequest } from 'next/server'

import { createClient } from '@/src/lib/supabase/server'

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash')
  const type = request.nextUrl.searchParams.get('type')

  if (tokenHash && type === 'email') {
    const supabase = await createClient()

    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'email',
    })

    if (!error) {
      return NextResponse.redirect(new URL('/', request.url), {
        headers: {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      })
    }
  }

  return new Response('Invalid or expired confirmation link.', {
    status: 400,
    headers: {
      'Cache-Control': 'no-store',
    },
  })
}
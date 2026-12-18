import "server-only";
import {
  createServerClient,
  type CookieMethodsServer,
  type SetAllCookies,
} from '@supabase/ssr'
import { cookies } from 'next/headers'

import type { Database } from '@/src/types/database.types'
import { supabaseConfig } from './config'

function createCookieClient(cookieMethods: CookieMethodsServer, authFetch?: typeof fetch) {
  return createServerClient<Database>(
    supabaseConfig.url,
    supabaseConfig.publishableKey,
    {
      cookies: cookieMethods,
      global: { fetch: authFetch },
    },
  )
}

export async function createClient() {
  const cookieStore = await cookies()

  return createCookieClient({
    getAll: () => cookieStore.getAll(),
    setAll(cookiesToSet) {
      try {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options)
        }
      } catch {
        // Server Components cannot write cookies.
        // Session refresh will be handled by the Proxy.
      }
    },
  })
}

export async function signOutCurrentSession() {
  const cookieStore = await cookies()
  const sessionCookies = new Map(cookieStore.getAll().map((cookie) => [cookie.name, cookie]))
  const cookieWrites = new Map<string, Parameters<SetAllCookies>[0][number]>()
  let revocationRejected = false

  // Supabase clears the local session before revoking it. Stage cookie changes
  // until revocation succeeds, while exposing any refreshed chunks to the SDK.
  const supabase = createCookieClient({
    getAll: () => Array.from(sessionCookies.values()),
    setAll(cookiesToSet) {
      for (const cookie of cookiesToSet) {
        cookieWrites.set(cookie.name, cookie)

        if (cookie.options?.maxAge === 0) {
          sessionCookies.delete(cookie.name)
        } else {
          sessionCookies.set(cookie.name, { name: cookie.name, value: cookie.value })
        }
      }
    },
  }, async (input, init) => {
    const response = await fetch(input, init)
    const url = new URL(input instanceof Request ? input.url : input)

    // The SDK treats some non-success logout responses as successful sign-outs.
    if (!response.ok && url.pathname.endsWith('/auth/v1/logout')) {
      revocationRejected = true
    }

    return response
  })

  const { error } = await supabase.auth.signOut({ scope: 'local' })

  if (error || revocationRejected) {
    return false
  }

  for (const { name, value, options } of cookieWrites.values()) {
    cookieStore.set(name, value, options)
  }

  return true
}

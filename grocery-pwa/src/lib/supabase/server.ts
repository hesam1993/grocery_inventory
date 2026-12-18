import "server-only";
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

import type { Database } from '@/src/types/database.types'
import { supabaseConfig } from './config'

export async function createClient(
  applyCookieWrite: (write: () => void) => void = (write) => write(),
) {
  const cookieStore = await cookies()

  return createServerClient<Database>(
    supabaseConfig.url,
    supabaseConfig.publishableKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          applyCookieWrite(() => {
            try {
              cookiesToSet.forEach(({ name, value, options }) => {
                cookieStore.set(name, value, options)
              })
            } catch {
              // Server Components cannot write cookies.
              // Session refresh will be handled by the Proxy.
            }
          })
        },
      },
    },
  )
}

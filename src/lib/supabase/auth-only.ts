import 'server-only'

import { createClient } from '@supabase/supabase-js'

import type { Database } from '@/src/types/database.types'

import { supabaseConfig } from './config'

export function createAuthClient(authFetch?: typeof fetch) {
  return createClient<Database>(supabaseConfig.url, supabaseConfig.publishableKey, {
    global: { fetch: authFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export function createAuthAdmin(authFetch?: typeof fetch) {
  const key = process.env.SUPABASE_SECRET_KEY
  if (!key) throw new Error('SUPABASE_SECRET_KEY is required for account email flows.')
  return createClient<Database>(supabaseConfig.url, key, {
    global: { fetch: authFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

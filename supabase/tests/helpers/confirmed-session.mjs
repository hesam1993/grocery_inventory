import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'

export async function confirmedSession({ url, key, adminKey }, name) {
  const admin = createClient(url, adminKey, { auth: { persistSession: false } })
  const email = `household-test-${randomUUID()}@example.com`
  const password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  })
  assert.ifError(error)

  const cookies = new Map()
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => [...cookies.values()],
      setAll: (updates) => {
        for (const { name, value } of updates) cookies.set(name, { name, value })
      },
    },
  })
  const auth = await supabase.auth.signInWithPassword({ email, password })
  assert.ifError(auth.error)

  return {
    supabase,
    id: data.user.id,
    cookie: () => [...cookies.values()].map(({ name, value }) => `${name}=${value}`).join('; '),
  }
}

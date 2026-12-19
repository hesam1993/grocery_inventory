import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'

const {
  SUPABASE_TEST_URL: url,
  SUPABASE_TEST_KEY: key,
  SUPABASE_TEST_ADMIN_KEY: adminKey,
  APP_TEST_URL: app,
} = process.env

const isLocal = (value) => value && ['localhost', '127.0.0.1'].includes(new URL(value).hostname)
if (!isLocal(url) || !key || !adminKey || !isLocal(app)) {
  throw new Error(
    'Set SUPABASE_TEST_URL, SUPABASE_TEST_KEY, SUPABASE_TEST_ADMIN_KEY, and APP_TEST_URL for a disposable local Supabase stack and app.',
  )
}

async function checked(request) {
  const { data, error } = await request
  assert.ifError(error)
  return data
}

function request(path, cookie) {
  return fetch(new URL(path, app), { headers: cookie ? { cookie } : {} })
}

async function person(name) {
  const admin = createClient(url, adminKey, { auth: { persistSession: false } })
  const email = `pwa-${randomUUID()}@example.com`
  const password = randomUUID()
  const { user } = await checked(
    admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } }),
  )
  const cookies = new Map()
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => [...cookies.values()],
      setAll: (updates) => {
        for (const { name, value } of updates) cookies.set(name, { name, value })
      },
    },
  })
  await checked(supabase.auth.signInWithPassword({ email, password }))

  return {
    supabase,
    id: user.id,
    cookie: () => [...cookies.values()].map(({ name, value }) => `${name}=${value}`).join('; '),
  }
}

test('installation and offline fallback assets are available without signing in', async () => {
  const [manifestResponse, fallback, worker] = await Promise.all([
    request('/manifest.webmanifest'),
    request('/pwa/offline.html'),
    request('/sw.js'),
  ])
  assert.equal(manifestResponse.status, 200)
  assert.match(manifestResponse.headers.get('content-type'), /manifest\+json/)
  const manifest = await manifestResponse.json()
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  assert.equal(manifest.display, 'standalone')

  for (const size of [192, 512]) {
    const icon = manifest.icons.find((icon) => icon.sizes === `${size}x${size}`)
    assert.ok(icon)
    const response = await request(icon.src)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/png')
    const png = Buffer.from(await response.arrayBuffer())
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }

  assert.equal(worker.status, 200)
  assert.match(worker.headers.get('content-type'), /javascript/)
  assert.equal(fallback.status, 200)
  assert.equal(fallback.headers.get('set-cookie'), null)
  const offline = await fallback.text()
  assert.match(offline, /<h1>You’re offline<\/h1>/)
  assert.match(offline, /<a href="\/">Retry<\/a>/)
})

async function verify(cookie, status) {
  const response = await request('/household-access', cookie)
  assert.equal(response.status, status)
  assert.match(response.headers.get('cache-control'), /private.*no-store/)
  return response.json()
}

test('verification tracks current membership and rejects an old session without caching either result', async () => {
  assert.deepEqual(await verify(undefined, 401), { status: 'signed-out' })
  const [owner, member] = await Promise.all([person('PWA Owner'), person('PWA Member')])
  const originalCookie = member.cookie()
  const onboarding = await verify(originalCookie, 200)
  assert.equal(onboarding.status, 'verified')
  assert.equal(onboarding.hasMembership, false)

  await checked(owner.supabase.rpc('create_household', { p_name: 'PWA verification household' }))
  const [invitation] = await checked(owner.supabase.rpc('create_household_invitation'))
  await checked(member.supabase.rpc('redeem_household_invitation', { p_token: invitation.token }))

  const joined = await verify(originalCookie, 200)
  assert.equal(joined.hasMembership, true)
  assert.notEqual(joined.scope, onboarding.scope)
  const dashboard = await request('/', originalCookie)
  assert.match(dashboard.headers.get('cache-control'), /private.*no-store/)
  assert.match(await dashboard.text(), /PWA verification household/)

  const { id } = await checked(
    member.supabase.from('members').select('id').eq('user_id', member.id).single(),
  )
  assert.equal(
    await checked(
      owner.supabase.rpc('change_household_membership', {
        p_membership_id: id,
        p_change: 'remove',
      }),
    ),
    'changed',
  )
  assert.deepEqual(await verify(originalCookie, 200), onboarding)
  const afterRemoval = await (await request('/', originalCookie)).text()
  assert.match(afterRemoval, /Create a household/)
  assert.doesNotMatch(afterRemoval, /PWA verification household/)

  await checked(member.supabase.auth.signOut({ scope: 'global' }))
  assert.deepEqual(await verify(originalCookie, 401), { status: 'signed-out' })
})

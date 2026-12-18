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
  MAILPIT_TEST_URL: inbox,
} = process.env

const isLocal = (value) => value && ['localhost', '127.0.0.1'].includes(new URL(value).hostname)
if (!isLocal(url) || !key || !adminKey || (app && !isLocal(app)) || (inbox && !isLocal(inbox))) {
  throw new Error('Use a disposable local Supabase stack and app for the account recovery tests.')
}

const client = (apiKey = key) => createClient(url, apiKey, { auth: { persistSession: false } })

async function checked(request) {
  const { data, error } = await request
  assert.ifError(error)
  return data
}

async function account() {
  const email = `recovery-${randomUUID()}@example.com`
  const password = randomUUID()
  const { user } = await checked(
    client(adminKey).auth.admin.createUser({ email, password, email_confirm: true }),
  )
  return { email, password, user }
}

async function signIn(credentials) {
  const supabase = client()
  const { session } = await checked(supabase.auth.signInWithPassword(credentials))
  return { supabase, session }
}

function dataAccess(token) {
  return createClient(url, key, { accessToken: async () => token })
}

test('the household Data API immediately denies both raw tokens after the password changes', async () => {
  const credentials = await account()
  const first = await signIn(credentials)
  const second = await signIn(credentials)
  await checked(first.supabase.rpc('create_household', { p_name: 'Recovery tests' }))

  const oldTokens = [first.session.access_token, second.session.access_token]
  for (const token of oldTokens) {
    assert.equal((await checked(dataAccess(token).from('households').select('id'))).length, 1)
  }

  const password = randomUUID()
  await checked(client(adminKey).auth.admin.updateUserById(credentials.user.id, { password }))
  for (const token of oldTokens) {
    const read = await dataAccess(token).from('households').select('id')
    assert.equal(read.error?.code, '42501')
    const write = await dataAccess(token).rpc('create_household', { p_name: 'Denied' })
    assert.equal(write.error?.code, '42501')
  }

  assert.ok((await client().auth.signInWithPassword(credentials)).error)
  const fresh = await signIn({ email: credentials.email, password })
  assert.equal((await checked(fresh.supabase.from('households').select('id'))).length, 1)
})

async function post(path, fields, cookie) {
  return fetch(new URL(path, app), {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: new URL(app).origin, ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(fields),
  })
}

async function messagesFor(email, subject) {
  const response = await fetch(new URL('/api/v1/messages', inbox))
  assert.ok(response.ok)
  const { messages } = await response.json()
  return messages.filter(
    (message) =>
      message.Subject === subject && message.To.some((recipient) => recipient.Address === email),
  )
}

async function emailMessage(email, subject, excludedId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const message = (await messagesFor(email, subject)).find(({ ID }) => ID !== excludedId)
    if (message) {
      const response = await fetch(new URL(`/api/v1/message/${message.ID}`, inbox))
      assert.ok(response.ok)
      return response.json()
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail(`Local inbox did not receive email with subject "${subject}"`)
}

function messageLink(message) {
  const href = message.HTML.match(/href="([^"]+)"/)?.[1]
  assert.ok(href)
  return new URL(href.replaceAll('&amp;', '&'))
}

function cookiesFrom(response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';', 1)[0])
    .join('; ')
}

async function appSessionCookie(session) {
  const values = new Map()
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => [...values].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) values.set(name, value)
      },
    },
  })
  await checked(supabase.auth.setSession(session))
  return [...values].map(([name, value]) => `${name}=${value}`).join('; ')
}

const recoverySubject = 'Reset your My Pantry password'

test('reset email preview works across browsers, only the confirmed update consumes the link, and both prior sessions end', async () => {
  const credentials = await account()
  const first = await signIn(credentials)
  const second = await signIn(credentials)
  await checked(first.supabase.rpc('create_household', { p_name: 'Password reset tests' }))
  const oldAppCookie = await appSessionCookie(first.session)
  const before = await fetch(new URL('/', app), { headers: { cookie: oldAppCookie } })
  assert.match(await before.text(), /Password reset tests/)

  const requested = await post('/auth/account-email', {
    kind: 'recovery',
    email: credentials.email,
  })
  const unknown = await post('/auth/account-email', {
    kind: 'recovery',
    email: `${randomUUID()}@example.com`,
  })
  const repeated = await post('/auth/account-email', {
    kind: 'recovery',
    email: credentials.email.toUpperCase(),
  })
  for (const response of [requested, unknown, repeated]) {
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('location'), '/forgot-password?sent=1')
  }

  const link = messageLink(await emailMessage(credentials.email, recoverySubject))
  assert.equal(link.pathname, '/reset-password')
  assert.equal((await messagesFor(credentials.email, recoverySubject)).length, 1)
  const preview = await fetch(link)
  assert.ok(preview.ok)
  assert.match(await preview.text(), /Continue to password reset/)
  assert.equal(preview.headers.getSetCookie().length, 0)
  const token = link.searchParams.get('token_hash')

  // A raw recovery token is not accepted by the signup confirmation route.
  const forged = await fetch(new URL(`/auth/confirm?type=email&token_hash=${token}`, app), {
    redirect: 'manual',
  })
  assert.equal(forged.headers.get('location'), '/auth/confirm/error')

  const continued = await post('/auth/recovery/continue', { token })
  const cookie = cookiesFrom(continued)
  assert.match(cookie, /^password-recovery=[^;]+$/)
  assert.match(continued.headers.get('set-cookie'), /HttpOnly/i)
  assert.equal(continued.headers.get('location'), '/reset-password')

  const dashboard = await fetch(new URL('/', app), { headers: { cookie }, redirect: 'manual' })
  // Next can stream the redirect after the shared page shell.
  assert.match(`${dashboard.headers.get('location')} ${await dashboard.text()}`, /\/login/)
  const reset = await fetch(new URL('/reset-password', app), { headers: { cookie } })
  assert.match(await reset.text(), /Confirm new password/)

  const password = randomUUID()
  const mismatch = await post(
    '/reset-password/update',
    { password, confirmPassword: 'wrong-password' },
    cookie,
  )
  assert.equal(mismatch.headers.get('location'), '/reset-password?error=password')
  const completed = await post(
    '/reset-password/update',
    { password, confirmPassword: password },
    cookie,
  )
  assert.equal(completed.headers.get('location'), '/login?passwordReset=1')
  assert.match(completed.headers.get('set-cookie'), /password-recovery=;/)
  const notice = await emailMessage(credentials.email, 'Your My Pantry password changed')
  assert.ok(!notice.HTML.includes(password) && !notice.HTML.includes(token))

  const replay = await post(
    '/reset-password/update',
    { password, confirmPassword: password },
    cookie,
  )
  assert.equal(replay.headers.get('location'), '/reset-password?error=link')
  for (const { session } of [first, second]) {
    const denied = await dataAccess(session.access_token).from('households').select('id')
    assert.equal(denied.error?.code, '42501')
  }
  const after = await fetch(new URL('/', app), {
    headers: { cookie: oldAppCookie },
    redirect: 'manual',
  })
  const afterBody = await after.text()
  assert.match(`${after.headers.get('location')} ${afterBody}`, /\/login/)
  assert.doesNotMatch(afterBody, /Password reset tests/)
  assert.ok((await client().auth.signInWithPassword(credentials)).error)
  const fresh = await signIn({ email: credentials.email, password })
  assert.equal((await checked(fresh.supabase.from('households').select('id'))).length, 1)
})

test('a Supabase recovery OTP session cannot read or change household data', async () => {
  const credentials = await account()
  const { supabase } = await signIn(credentials)
  await checked(supabase.rpc('create_household', { p_name: 'Restricted recovery session' }))
  await post('/auth/account-email', { kind: 'recovery', email: credentials.email })
  const link = messageLink(await emailMessage(credentials.email, recoverySubject))
  const { session } = await checked(
    client().auth.verifyOtp({
      type: 'recovery',
      token_hash: link.searchParams.get('token_hash'),
    }),
  )
  const recoveryData = dataAccess(session.access_token)
  assert.equal((await recoveryData.from('households').select('id')).error?.code, '42501')
  assert.equal(
    (await recoveryData.rpc('create_household', { p_name: 'Denied' })).error?.code,
    '42501',
  )
  assert.equal(
    (
      await recoveryData.rpc('approve_signup_session', {
        p_session_id: randomUUID(),
        p_user_id: credentials.user.id,
      })
    ).error?.code,
    '42501',
  )
})

test('resent signup confirmation activates the original account and opens an approved app session', async () => {
  const email = `confirm-${randomUUID()}@example.com`
  const password = randomUUID()
  const { user, session } = await checked(client().auth.signUp({ email, password }))
  assert.equal(session, null)
  const subject = 'Confirm your My Pantry account'
  const firstEmail = await emailMessage(email, subject)
  const original = messageLink(firstEmail)
  // The disposable local Auth config limits sends for the same address to one per second.
  await new Promise((resolve) => setTimeout(resolve, 1100))

  const resend = await post('/auth/account-email', { kind: 'confirmation', email })
  assert.equal(resend.headers.get('location'), '/resend-confirmation?sent=1')
  const resent = messageLink(await emailMessage(email, subject, firstEmail.ID))
  assert.notEqual(resent.searchParams.get('token_hash'), original.searchParams.get('token_hash'))
  const obsolete = await fetch(original, { redirect: 'manual' })
  assert.equal(obsolete.headers.get('location'), '/auth/confirm/error')

  const response = await fetch(resent, { redirect: 'manual' })
  assert.equal(response.headers.get('location'), '/')
  const cookie = cookiesFrom(response)
  assert.match(cookie, /sb-.*-auth-token/)
  const dashboard = await fetch(new URL('/', app), { headers: { cookie } })
  assert.match(await dashboard.text(), /Create a household|Join a household/)
  const { session: signedIn } = await signIn({ email, password })
  assert.equal(signedIn.user.id, user.id)
})

test('a later password reset link supersedes an earlier link before it can modify the account', async () => {
  const credentials = await account()
  await post('/auth/account-email', { kind: 'recovery', email: credentials.email })
  const original = await emailMessage(credentials.email, recoverySubject)
  const originalToken = messageLink(original).searchParams.get('token_hash')

  // Request the second email through Auth after its local send cooldown.
  // The app applies a longer cooldown to its own form.
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await checked(client().auth.resetPasswordForEmail(credentials.email))
  const replacement = await emailMessage(credentials.email, recoverySubject, original.ID)
  const replacementToken = messageLink(replacement).searchParams.get('token_hash')
  assert.notEqual(replacementToken, originalToken)

  const password = randomUUID()
  const obsolete = await post('/auth/recovery/continue', { token: originalToken })
  const denied = await post(
    '/reset-password/update',
    { password, confirmPassword: password },
    cookiesFrom(obsolete),
  )
  assert.equal(denied.headers.get('location'), '/reset-password?error=link')
  await signIn(credentials)

  const current = await post('/auth/recovery/continue', { token: replacementToken })
  const applied = await post(
    '/reset-password/update',
    { password, confirmPassword: password },
    cookiesFrom(current),
  )
  assert.equal(applied.headers.get('location'), '/login?passwordReset=1')
  await signIn({ email: credentials.email, password })
})

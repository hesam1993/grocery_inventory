import assert from 'node:assert/strict'
import { test } from 'node:test'

const app = process.env.APP_TEST_URL
if (!app || new URL(app).hostname !== '127.0.0.1') throw Error('Use a disposable local app')
const enabled = process.env.GOOGLE_AUTH_ORIGIN === app

function start(fields = {}, origin = app) {
  return fetch(app + '/auth/google', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams(fields),
    redirect: 'manual',
  })
}

test('Google initiation is opt-in and requests a PKCE challenge and account choice', async () => {
  const response = await start()
  if (!enabled) {
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('location'), '/login?google=failed#')
    const retry = await start({ page: 'register', next: 'shopping-list' })
    assert.equal(retry.headers.get('location'), '/register?next=shopping-list&google=failed#')
    return
  }
  assert.equal(response.status, 303)
  const url = new URL(response.headers.get('location'))
  assert.equal(url.pathname, '/auth/v1/authorize')
  assert.equal(url.searchParams.get('provider'), 'google')
  assert.equal(url.searchParams.get('redirect_to'), app + '/auth/google')
  assert.equal(url.searchParams.get('prompt'), 'select_account')
  assert.equal(url.searchParams.get('scopes'), 'openid email profile')
  assert.equal(url.searchParams.get('code_challenge_method'), 's256')
  assert.ok(url.searchParams.get('code_challenge'))
  assert.match(response.headers.get('set-cookie'), /code-verifier/)
  assert.equal((await start({}, 'https://other.example')).status, 403)
})

test(
  'Google retries preserve only internal destinations and consume the pending attempt',
  { skip: !enabled },
  async () => {
    const invitation = 'a'.repeat(64)
    for (const [fields, query, location] of [
      [
        { page: 'register', invitation, next: 'shopping-list' },
        'error=access_denied',
        '/register?invitation=' + invitation + '#',
      ],
      [
        { next: 'shopping-list' },
        'error_code=signup_disabled',
        '/login?next=shopping-list&google=closed#',
      ],
      [
        { page: '//evil.test', next: '//evil.test', invitation: 'invalid' },
        '',
        '/login?google=failed#',
      ],
      [{}, 'code=invalid', '/login?google=failed#'],
    ]) {
      const response = await start(fields)
      assert.ok(!response.headers.get('location').includes(invitation))
      const cookie = response.headers
        .getSetCookie()
        .map((s) => s.split(';')[0])
        .join('; ')
      const result = await fetch(app + '/auth/google?' + query, {
        headers: { cookie },
        redirect: 'manual',
      })
      assert.equal(result.headers.get('location'), location)
      assert.match(result.headers.get('set-cookie'), /google-return=;/)
      assert.equal(result.headers.get('referrer-policy'), 'no-referrer')
    }
    const replay = await fetch(app + '/auth/google?code=unused', { redirect: 'manual' })
    assert.equal(replay.headers.get('location'), '/login?google=failed#')
  },
)

test('both pages offer Google independently of password fields when configured', async () => {
  for (const page of ['login', 'register']) {
    const html = await (await fetch(app + '/' + page + '?google=closed')).text()
    assert.equal(html.includes('Continue with Google'), enabled)
    assert.match(html, /Registration is currently closed/)
    if (enabled) {
      assert.match(html, /action="\/auth\/google"[^>]*>.*?<\/form>.*?type="email"/s)
    }
  }
})

test(
  'empty forms reach the account chooser and cancellation clears provider details',
  {
    skip: !enabled || process.env.CHECK_CHROME !== '1',
  },
  async (t) => {
    const { chromium } = await import('playwright-core')
    const browser = await chromium.launch({ channel: 'chrome' })
    t.after(() => browser.close())
    for (const [entry, width] of [
      ['login', 375],
      ['register', 1200],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme: 'dark' })
      page.setDefaultTimeout(10000)
      // Keep Google off the network. Return the same state through local Supabase.
      await page.route('https://accounts.google.com/**', (route) => route.abort())
      await page.goto(app + '/' + entry + '?next=shopping-list')
      const request = page.waitForRequest('https://accounts.google.com/**')
      await page.getByRole('button', { name: 'Continue with Google' }).click({ noWaitAfter: true })
      const chooser = new URL((await request).url())
      assert.equal(chooser.searchParams.get('prompt'), 'select_account')
      assert.deepEqual(
        new Set(chooser.searchParams.get('scope').split(' ')),
        new Set(['openid', 'email', 'profile']),
      )
      const callback = new URL(chooser.searchParams.get('redirect_uri'))
      assert.equal(callback.origin, new URL(process.env.SUPABASE_TEST_URL).origin)
      callback.search = new URLSearchParams({
        error: 'access_denied',
        state: chooser.searchParams.get('state'),
      })
      await page.goto(callback.href)
      const result = new URL(page.url())
      assert.equal(result.pathname, '/' + entry)
      assert.equal(result.search, '?next=shopping-list')
      assert.equal(result.hash, '')
    }
  },
)

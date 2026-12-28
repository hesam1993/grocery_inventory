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
  if (!enabled) return assert.equal(response.status, 404)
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
        '/register?invitation=' + invitation,
      ],
      [
        { next: 'shopping-list' },
        'error_code=signup_disabled',
        '/login?next=shopping-list&google=closed',
      ],
      [
        { page: '//evil.test', next: '//evil.test', invitation: 'invalid' },
        '',
        '/login?google=failed',
      ],
      [{}, 'code=invalid', '/login?google=failed'],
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
    assert.equal(replay.headers.get('location'), '/login?google=failed')
  },
)

test('both pages offer Google independently of password fields when configured', async () => {
  for (const page of ['login', 'register']) {
    const html = await (await fetch(app + '/' + page + '?google=closed')).text()
    assert.equal(html.includes('Continue with Google'), enabled)
    if (enabled) {
      assert.match(html, /Registration is currently closed/)
      assert.match(html, /action="\/auth\/google"[^>]*>.*?<\/form>.*?type="email"/s)
    }
  }
})

import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright-core'
import { app, file, signIn, seed } from './fixture.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
let phase = 'fixture'
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7000)
  const db = await signIn(page, 'Owner')
  const {
    data: { session },
  } = await db.auth.getSession()
  const expiry = session.expires_at * 1000
  assert.ok(expiry - Date.now() <= 121000)
  await seed(db)
  const endpoint = app + '/household-access'
  const first = await page.request.get(endpoint)
  assert.equal(first.status(), 200)
  const { scope, hasMembership } = await first.json()
  assert.ok(scope && hasMembership)
  await page.goto(app + '/inventory', { waitUntil: 'networkidle' })
  const control = page.getByRole('button', { name: 'Restock Alpha', exact: true })
  await control.waitFor()
  for (const operation of ['household_session_is_valid', 'members']) {
    phase = operation
    writeFileSync(file + '.unavailable', operation)
    try {
      phase = operation + ' endpoint'
      const response = await page.request.get(endpoint)
      assert.equal(response.status(), 503)
      assert.deepEqual(await response.json(), { status: 'unavailable' })
      phase = operation + ' document'
      const document = await page.request.get(app + '/inventory')
      const body = await document.text()
      assert.ok(!body.includes('Alpha') && !body.includes('Benchmark'))
      phase = operation + ' focus'
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await page.getByText('Unable to verify household access.').waitFor()
      assert.equal(await page.getByRole('main').count(), 0)
      assert.equal(await page.getByRole('banner').count(), 0)
    } finally {
      unlinkSync(file + '.unavailable')
    }
    phase = operation + ' retry'
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await control.waitFor()
    console.log(operation, 'unavailable and retry passed')
  }
  // Enter the installed Auth client's 90-second renewal window with a real session.
  phase = 'renewal'
  await delay(Math.max(0, expiry - Date.now() - 85000))
  assert.ok(Date.now() < expiry)
  const refreshed = await page.request.get(endpoint)
  assert.equal(refreshed.status(), 200)
  assert.ok((await refreshed.json()).scope === scope)
  assert.ok(refreshed.headers()['set-cookie'])
  // Inspect the browser's replacement session in memory. This reader cannot
  // refresh the cookie itself and never emits session material.
  const reader = createServerClient(process.env.SUPABASE_TEST_URL, process.env.SUPABASE_TEST_KEY, {
    cookies: {
      getAll: () => page.context().cookies(app),
      setAll: () => {
        throw Error()
      },
    },
    global: {
      fetch: async () => {
        throw Error()
      },
    },
  })
  const renewed = await reader.auth.getSession()
  assert.ok(renewed.data.session?.expires_at * 1000 > expiry)
  const again = await page.request.get(endpoint)
  assert.equal(again.status(), 200)
  assert.ok((await again.json()).scope === scope)
  assert.ok(!again.headers()['set-cookie'])
  console.log('near-expiry renewal passed')
} catch {
  console.error('Authorization probe failed', phase)
  process.exitCode = 1
} finally {
  await browser.close()
}

import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, size, warm } from './fixture.mjs'
import { operationMetrics, summarizeRows } from './metrics.mjs'
import { observeTraffic } from './observe-route.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const samples = new Map()
let phase = 'setup'
async function round() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(7000)
  const target = await setup(page)
  const settle = observeTraffic(page, file, async () => {})
  const button = (name) => page.getByRole('button', { name, exact: true })
  const go = (path) => page.goto(app + path, { waitUntil: 'networkidle' })
  async function measure(operation, control, done, state = 'visible') {
    phase = operation
    writeFileSync(file, '')
    await control.click()
    await done.waitFor({ state })
    const result = operationMetrics(await settle())
    if (
      result.actionCalls !== 1 ||
      result[operation + 'Calls'] !== 1 ||
      !result.claimsCalls ||
      !result.household_session_is_validCalls
    )
      throw Error()
    if (!samples.has(operation)) samples.set(operation, [])
    samples.get(operation).push(result)
  }
  await go('/')
  const dialog = page.getByRole('dialog')
  await page.getByRole('link', { name: 'Confirm household time zone' }).click()
  await dialog.getByLabel('Household time zone').fill('Europe/Rome')
  await measure('set_reminder_time_zone', button('Confirm time zone'), button('Save time zone'))
  await button('Close').click()
  await measure(
    'set_reminder_consent',
    page.getByRole('switch', { name: 'Email reminders' }),
    page.getByRole('switch', { checked: true }),
  )
  await button('Manage').click()
  await button('Household name').click()
  await dialog.getByLabel('Household name', { exact: true }).fill('Renamed')
  await measure(
    'households',
    button('Save household name'),
    dialog.getByText('Household name updated.'),
  )
  await button('Close').click()
  await button('1 member').click()
  await measure(
    'create_household_invitation',
    button('Create invitation'),
    dialog.getByRole('link', { name: 'Invitation link' }),
  )
  await measure('revoke_household_invitation', button('Revoke'), button('Revoke'), 'hidden')
  await go('/inventory')
  await button('Consume Alpha').click()
  await page.getByText('Alpha · 1 → 0 each').waitFor()
  await settle()
  await measure('undo_pantry_action', button('Undo'), page.getByText('Undid change to Alpha.'))
  await go('/inventory?stock=' + target)
  await measure(
    'change_product_archive',
    button('Archive product'),
    page.getByRole('link', { name: 'View archived product Alpha' }),
  )
  await page.close()
}
try {
  for (let i = 0; i <= warm; i++) await round()
  for (const [operation, rows] of samples)
    console.log(JSON.stringify({ operation, size, warm, metrics: summarizeRows(rows) }))
} catch {
  console.error('Action profile failed at', phase)
  process.exitCode = 1
} finally {
  await browser.close()
}

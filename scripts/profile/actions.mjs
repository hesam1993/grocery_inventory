import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, setup, signIn, size, warm } from './fixture.mjs'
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
  async function measure(operation, control, done, state = 'visible', label = operation) {
    phase = label
    writeFileSync(file, '')
    await control.click()
    await done.waitFor({ state })
    const result = operationMetrics(await settle())
    if (
      result.actionCalls !== 1 ||
      result[operation + 'Calls'] !== 1 ||
      (operation !== 'unsubscribe_reminder_digest' &&
        (!result.claimsCalls || !result.household_session_is_validCalls))
    )
      throw Error()
    if (!samples.has(label)) samples.set(label, [])
    samples.get(label).push(result)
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
  await measure('dismiss_pantry_action', button('Dismiss'), button('Dismiss'), 'hidden')
  await go('/inventory?stock=' + target)
  await measure(
    'change_product_archive',
    button('Archive product'),
    page.getByRole('link', { name: 'View archived product Alpha' }),
  )
  await page.getByRole('link', { name: 'View archived product Alpha' }).click()
  await page.locator('#restore-count').fill('1')
  await settle()
  await measure(
    'change_product_archive',
    button('Confirm count and restore'),
    button('Restock Alpha'),
    'visible',
    'restore',
  )

  // Use fresh accounts with no membership. Keep the one-use invitation in memory only.
  phase = 'setup'
  await page.context().clearCookies()
  const owner = await signIn(page, 'New Owner')
  await go('/')
  await page.getByLabel('Household name').fill('New pantry')
  await measure('create_household', button('Create household'), button('1 member'))
  const ownerCookies = await page.context().cookies(app)
  const { data } = await owner.rpc('create_household_invitation')
  await page.context().clearCookies()
  await signIn(page, 'New Member')
  await go('/invitations/' + data[0].token)
  await measure('redeem_household_invitation', button('Join'), button('2 members'))
  await page.context().clearCookies()
  await page.context().addCookies(ownerCookies)
  await go('/')
  await button('2 members').click()
  await measure('change_household_membership', button('Promote to owner'), button('Step down'))
  await page.context().clearCookies()
  await go('/reminders/unsubscribe?token=' + crypto.randomUUID())
  await measure(
    'unsubscribe_reminder_digest',
    button('Unsubscribe from reminders'),
    page.getByText('Your unsubscribe request has been processed.'),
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

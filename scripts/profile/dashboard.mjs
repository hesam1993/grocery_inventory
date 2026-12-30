import assert from 'node:assert/strict'
import { writeFileSync, rmSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { app, file, seed, signIn, size } from './fixture.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const hold = file + '.hold'
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(4500)
  const owner = await signIn(page, 'Profiler')
  await seed(owner)
  await page.goto(app)
  for (const [operation, label] of [
    ['latest_pantry_action', 'latest change'],
    ['list_household_members', 'household members'],
    ['household_activity', 'recent activity'],
    ['reminder_settings', 'reminder settings'],
    ['household_invitations', 'invitations'],
  ]) {
    writeFileSync(hold, operation)
    await page.goto(app, { waitUntil: 'commit' })
    await page.getByRole('heading', { name: 'Benchmark' }).waitFor()
    await page.getByRole('link', { name: 'Shopping list (' + size + ')', exact: true }).waitFor()
    await page
      .getByText(size + ' products · ' + size + ' need restocking', { exact: true })
      .waitFor()
    await page
      .getByRole('region', { name: 'Needs restocking' })
      .getByRole('link', { name: /Alpha/ })
      .waitFor()
    for (const name of ['View inventory', 'View shopping list'])
      await page.getByRole('link', { name }).click({ trial: true })
    console.log(operation, 'usable ms', await page.evaluate(() => performance.now()))
    const draft = page.getByLabel('Household name', { exact: true })
    if (label === 'reminder settings') {
      await page.getByRole('button', { name: 'Household settings, Benchmark' }).click()
      await draft.fill('Unsaved name')
    }
    if (label === 'invitations') await page.getByRole('button', { name: '1 member' }).click()
    const panel = label === 'reminder settings' ? page.getByRole('dialog') : page
    await panel
      .getByRole('status')
      .filter({ hasText: 'Loading ' + label })
      .waitFor()
    const alert = panel.getByRole('alert').filter({ hasText: label })
    rmSync(hold)
    await alert.waitFor()
    await alert.getByRole('button', { name: 'Retry' }).click()
    await alert.waitFor({ state: 'hidden' })
    if (label === 'reminder settings') {
      assert.equal(await draft.inputValue(), 'Unsaved name')
      await page.keyboard.press('Escape')
    }
    if (label === 'invitations') {
      await page.getByRole('button', { name: 'Create invitation' }).waitFor()
      await page.keyboard.press('Escape')
    }
    await page.getByRole('button', { name: 'Undo', exact: true }).waitFor()
    await page.getByRole('region', { name: 'Recent activity' }).getByRole('list').waitFor()
    await page.getByRole('button', { name: '1 member' }).waitFor()
    await page.getByText('Email reminders', { exact: true }).waitFor()
    assert.equal(await page.getByRole('alert').filter({ hasText: 'Unable' }).count(), 0)
  }

  for (const [name, destination] of [
    ['View inventory', 'Restock Alpha'],
    ['View shopping list', 'Bought Alpha'],
  ]) {
    writeFileSync(hold, 'household_activity')
    await page.goto(app, { waitUntil: 'commit' })
    await page.getByRole('status').filter({ hasText: 'Loading recent activity' }).waitFor()
    await page.getByRole('link', { name }).click()
    await page.getByRole('button', { name: destination, exact: true }).waitFor()
    rmSync(hold)
  }

  const member = await signIn(page, 'Member')
  await page.goto(app)
  for (const name of ['Create a household', 'Join a household'])
    await page.getByRole('heading', { name }).waitFor()
  const invitation = await owner.rpc('create_household_invitation')
  assert.ifError(invitation.error)
  const joined = await member.rpc('redeem_household_invitation', {
    p_token: invitation.data[0].token,
  })
  assert.ifError(joined.error)
  await page.goto(app)
  await page.getByRole('button', { name: '2 members' }).click()
  await page.getByRole('heading', { name: 'Household members' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Create invitation' }).count(), 0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Household settings, Benchmark' }).click()
  await page.getByRole('list', { name: 'Household members' }).waitFor()
  assert.equal(await page.getByLabel('Household name', { exact: true }).count(), 0)
  console.log('Dashboard panel recovery, onboarding and Member permissions passed')
} finally {
  rmSync(hold, { force: true })
  await browser.close()
}

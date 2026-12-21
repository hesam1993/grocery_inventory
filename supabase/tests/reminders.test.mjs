import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

import {
  runReminderDigests,
  sendAuthorizedDigest,
  sendDigest,
} from '../functions/reminder-digests/delivery.mjs'
import { handleReminderJob } from '../functions/reminder-digests/handler.mjs'
import { confirmedSession } from './helpers/confirmed-session.mjs'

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

const admin = createClient(url, adminKey, { auth: { persistSession: false } })
const config = { url, key, adminKey }
const sender = 'Reminders <reminders@example.test>'
const origin = 'https://groceries.example.test'

async function checked(request) {
  const { data, error } = await request
  assert.ifError(error)
  return data
}

async function person(name) {
  const account = await confirmedSession(config, name)
  const { user } = await checked(account.supabase.auth.getUser())
  return { ...account, email: user.email }
}

function membership(person) {
  return checked(
    person.supabase.from('members').select('id,house_id').eq('user_id', person.id).single(),
  )
}

async function household(owner) {
  await checked(owner.supabase.rpc('create_household', { p_name: 'Reminder tests' }))
  return membership(owner)
}

async function timeZone(person, id, zone = 'Europe/Berlin') {
  return checked(
    person.supabase.rpc('set_reminder_time_zone', { p_membership_id: id, p_time_zone: zone }),
  )
}

async function consent(person, id, enabled = true) {
  return checked(
    person.supabase.rpc('set_reminder_consent', { p_membership_id: id, p_enabled: enabled }),
  )
}

function settings(person, id) {
  return checked(person.supabase.rpc('reminder_settings', { p_membership_id: id }).maybeSingle())
}

async function join(owner, guest) {
  const [invitation] = await checked(owner.supabase.rpc('create_household_invitation'))
  await checked(guest.supabase.rpc('redeem_household_invitation', { p_token: invitation.token }))
  return membership(guest)
}

async function add(owner, houseId, stock = {}) {
  const { id } = await checked(
    owner.supabase.from('categories').select('id').eq('name', 'Other').single(),
  )
  return checked(
    owner.supabase.rpc('create_product_with_stock', {
      p_household_id: houseId,
      p_category_id: id,
      p_name: 'Private product name',
      p_unit: 'each',
      p_replenish: false,
      p_opening_quantity: '0',
      p_request_id: randomUUID(),
      ...stock,
    }),
  )
}

async function movement(owner, houseId, productId, type, amount) {
  return checked(
    owner.supabase.rpc('record_stock_movement', {
      p_household_id: houseId,
      p_product_id: productId,
      p_movement_type: type,
      p_amount: amount,
      p_expected_unit: 'each',
      p_request_id: randomUUID(),
    }),
  )
}

function reserve(now, recipients) {
  return checked(
    admin.rpc('claim_reminder_digest', {
      p_sender: sender,
      p_app_origin: origin,
      p_allowed_recipients: recipients,
      p_now: now,
    }),
  )
}

function authorize(now, recipients, lease) {
  return checked(
    admin.rpc('authorize_reminder_digest', {
      p_id: lease.id,
      p_attempt_id: lease.attemptId,
      p_sender: sender,
      p_app_origin: origin,
      p_allowed_recipients: recipients,
      p_now: now,
    }),
  )
}

async function claim(now, recipients) {
  const lease = await reserve(now, recipients)
  if (lease?.status !== 'claimed') return lease
  const delivery = await authorize(now, recipients, lease)
  return delivery ? { ...lease, ...delivery } : { status: 'skipped' }
}

async function claimDelivery(now, recipients) {
  for (let index = 0; index < 25; index += 1) {
    const delivery = await claim(now, recipients)
    if (delivery?.status === 'skipped') continue
    assert.equal(delivery?.status, 'claimed')
    return delivery
  }
  assert.fail('No delivery was claimed')
}

function finish(now, delivery, result) {
  return checked(
    admin.rpc('finish_reminder_digest', {
      p_id: delivery.id,
      p_attempt_id: delivery.attemptId,
      p_result: result.result,
      p_outcome: result.outcome,
      p_provider_id: result.providerId,
      p_acceptance_uncertain: result.acceptanceUncertain ?? false,
      p_now: now,
    }),
  )
}

test('only an owner confirms the time zone and each member controls their own opt-in', async () => {
  const [owner, guest] = await Promise.all([person('Reminder Owner'), person('Reminder Member')])
  const owned = await household(owner)
  const joined = await join(owner, guest)
  assert.deepEqual(await settings(guest, joined.id), {
    time_zone: null,
    verified_email: guest.email,
    subscribed: false,
  })
  assert.equal(await settings(guest, owned.id), null)
  assert.equal(await consent(guest, owned.id), 'not_allowed')
  assert.equal(await timeZone(guest, joined.id), 'not_allowed')
  assert.equal(await consent(guest, joined.id), 'time_zone_required')
  assert.equal(await timeZone(owner, owned.id, 'Invalid/Zone'), 'invalid_time_zone')
  assert.equal(await timeZone(owner, owned.id), 'saved')
  assert.equal(await consent(guest, joined.id), 'saved')
  assert.equal((await settings(guest, joined.id)).subscribed, true)
  assert.equal((await settings(owner, owned.id)).subscribed, false)

  const dashboard = await fetch(new URL('/', app), { headers: { cookie: guest.cookie() } })
  assert.equal(dashboard.status, 200)
  const html = await dashboard.text()
  assert.match(html, /Low-stock email reminders/)
  assert.match(html, /Turn off email reminders/)
  assert.doesNotMatch(html, /Confirm time zone/)
  assert.equal(await consent(guest, joined.id, false), 'saved')
  assert.equal((await settings(guest, joined.id)).subscribed, false)
})

test('concurrent jobs retry an ambiguous send once with the same payload and follow local DST', async () => {
  const owner = await person('Digest Retry Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id)
  await consent(owner, id)
  const product = await add(owner, houseId)
  await add(owner, houseId, { p_opening_quantity: '1' })
  const recipients = [owner.email]
  assert.equal(await claim('2026-03-28T16:59:59Z', recipients), null)
  assert.equal(await claim('2026-03-28T17:00:00Z', []), null)

  const provider = new Map()
  let requests = 0
  async function fakeResend(target, request) {
    assert.equal(target, 'https://api.resend.com/emails')
    requests += 1
    const key = new Headers(request.headers).get('Idempotency-Key')
    assert.ok(key)
    if (!provider.has(key)) {
      provider.set(key, request.body)
      throw new TypeError('Connection dropped after provider acceptance')
    }
    assert.equal(request.body, provider.get(key))
    return Response.json({ id: 'accepted-by-fake-provider' })
  }
  const run = (now) =>
    runReminderDigests({
      claim: () => reserve(now, recipients),
      authorize: (lease) => authorize(now, recipients, lease),
      finish: (delivery, result) => finish(now, delivery, result),
      send: (delivery) => sendDigest(delivery, 'fake-key', fakeResend),
    })

  const first = await Promise.all([run('2026-03-28T17:00:00Z'), run('2026-03-28T17:00:00Z')])
  assert.equal(
    first.reduce((total, result) => total + result.retry, 0),
    1,
  )
  assert.equal(requests, 1)
  assert.equal((await run('2026-03-28T17:05:00Z')).accepted, 1)
  assert.equal(requests, 2)
  assert.equal(provider.size, 1)
  const [{ text, to }] = [...provider.values()].map((body) => JSON.parse(body))
  assert.deepEqual(to, recipients)
  assert.match(text, /1 item is on your grocery shopping list/)
  assert.match(text, /https:\/\/groceries\.example\.test\/shopping-list/)
  assert.match(text, /Out of stock\n- Private product name\n/)
  assert.doesNotMatch(text, /Running low/)
  assert.equal(await claim('2026-03-29T16:00:00Z', recipients), null)

  await movement(owner, houseId, product, 'restock', '1')
  await movement(owner, houseId, product, 'consume', '1')
  assert.equal(await claim('2026-03-29T15:59:59Z', recipients), null)
  const reeligible = await claimDelivery('2026-03-29T16:00:00Z', recipients)
  assert.notEqual(reeligible.idempotencyKey, [...provider.keys()][0])
  await finish('2026-03-29T16:00:00Z', reeligible, {
    result: 'accepted',
    outcome: 'provider_accepted',
    providerId: 'accepted-next-day',
  })
})

test('the unsubscribe form requires confirmation and an old consent cannot retry after opt-out', async () => {
  const owner = await person('Digest Unsubscribe Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  await add(owner, houseId)
  const recipients = [owner.email]
  const delivery = await claimDelivery('2026-12-01T18:00:00Z', recipients)
  await finish('2026-12-01T18:00:00Z', delivery, { result: 'retry', outcome: 'timeout' })

  const token = delivery.payload.text.match(/unsubscribe\?token=([\da-f-]+)/)?.[1]
  assert.ok(token)
  const preview = await fetch(new URL(`/reminders/unsubscribe?token=${token}`, app))
  assert.match(await preview.text(), /Unsubscribe from reminders/)
  assert.equal((await settings(owner, id)).subscribed, true)
  const confirmation = await fetch(new URL('/reminders/unsubscribe/confirm', app), {
    method: 'POST',
    body: new URLSearchParams({ token }),
    redirect: 'manual',
  })
  assert.equal(confirmation.status, 303)
  assert.equal((await settings(owner, id)).subscribed, false)
  assert.equal(await consent(owner, id), 'saved')
  assert.deepEqual(await claim('2026-12-01T18:05:00Z', recipients), { status: 'skipped' })
  assert.equal(await claim('2026-12-01T18:10:00Z', recipients), null)
})

test('retries skip changed inventory and expire at household midnight', async () => {
  const owner = await person('Digest Expiry Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  const stock = await add(owner, houseId, {
    p_replenish: true,
    p_minimum: '1',
    p_target: '3',
    p_opening_quantity: '1',
  })
  const recipients = [owner.email]
  const dayOne = await claimDelivery('2026-12-02T18:00:00Z', recipients)
  await finish('2026-12-02T18:00:00Z', dayOne, { result: 'retry', outcome: 'timeout' })
  await movement(owner, houseId, stock, 'restock', '1')
  assert.deepEqual(await claim('2026-12-02T18:05:00Z', recipients), { status: 'skipped' })
  await movement(owner, houseId, stock, 'consume', '1')
  assert.equal(await claim('2026-12-02T18:10:00Z', recipients), null)

  const dayTwo = await claimDelivery('2026-12-03T18:00:00Z', recipients)
  await finish('2026-12-03T18:00:00Z', dayTwo, {
    result: 'retry',
    outcome: 'timeout',
    acceptanceUncertain: true,
  })
  assert.deepEqual(await claim('2026-12-04T00:00:00Z', recipients), { status: 'skipped' })
  assert.equal(await claim('2026-12-04T18:00:00Z', recipients), null)
})

test('a removed member and an address outside the staging allowlist cannot receive a retry', async () => {
  const [owner, guest] = await Promise.all([
    person('Digest Household Owner'),
    person('Digest Removed Member'),
  ])
  const owned = await household(owner)
  const joined = await join(owner, guest)
  await timeZone(owner, owned.id, 'UTC')
  await consent(guest, joined.id)
  await consent(owner, owned.id)
  await add(owner, owned.house_id)

  const delivery = await claimDelivery('2026-12-05T18:00:00Z', [guest.email])
  assert.deepEqual(delivery.payload.to, [guest.email])
  assert.equal(await claim('2026-12-05T18:00:00Z', [guest.email]), null)
  await finish('2026-12-05T18:00:00Z', delivery, { result: 'retry', outcome: 'timeout' })

  const removed = await checked(
    owner.supabase.rpc('change_household_membership', {
      p_membership_id: joined.id,
      p_change: 'remove',
    }),
  )
  assert.equal(removed, 'changed')
  assert.deepEqual(await claim('2026-12-05T18:05:00Z', [guest.email]), { status: 'skipped' })
  assert.equal(await claim('2026-12-05T18:10:00Z', [guest.email]), null)
})

test('changing a verified email invalidates old consent even if the original address returns', async () => {
  const owner = await person('Digest Email Changes Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  await add(owner, houseId)

  await checked(
    admin.auth.admin.updateUserById(owner.id, {
      email: `new-${randomUUID()}@example.com`,
      email_confirm: true,
    }),
  )
  assert.equal((await settings(owner, id)).subscribed, false)
  await checked(
    admin.auth.admin.updateUserById(owner.id, {
      email: owner.email,
      email_confirm: true,
    }),
  )
  assert.equal((await settings(owner, id)).subscribed, false)
  assert.equal(await claim('2026-12-06T18:00:00Z', [owner.email]), null)
})

test('a reservation cannot be sent after opt-out while the provider handoff is pending', async () => {
  const owner = await person('Planned Digest Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  await add(owner, houseId)

  const recipients = [owner.email]
  const planned = await reserve('2026-12-07T18:00:00Z', recipients)
  assert.equal(planned.status, 'claimed')
  assert.equal(planned.payload, undefined)
  await consent(owner, id, false)
  assert.equal(await authorize('2026-12-07T18:00:01Z', recipients, planned), null)
  assert.equal(await claim('2026-12-07T18:05:00Z', recipients), null)
})

test('a worker whose send authorization expired cannot submit the original payload', async () => {
  const owner = await person('Expired Authorization Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  await add(owner, houseId)

  const recipients = [owner.email]
  const start = '2026-12-08T18:00:00Z'
  const delivery = await claimDelivery(start, recipients)
  const result = await sendAuthorizedDigest(
    delivery,
    'fake-key',
    () => {
      assert.fail('Expired authorization attempted a provider request')
    },
    Date.parse('2026-12-08T18:02:01Z'),
  )
  assert.deepEqual(result, { result: 'retry', outcome: 'authorization_expired' })
  await finish('2026-12-08T18:02:01Z', delivery, result)
})

test('the paused job claims nothing and staging refuses to run without an allowlist', async () => {
  const request = new Request(`${origin}/functions/v1/reminder-digests`, { method: 'POST' })
  const env = {
    REMINDER_ENVIRONMENT: 'staging',
    REMINDER_RESEND_API_KEY: 'fake-key',
    REMINDER_FROM: sender,
    REMINDER_APP_ORIGIN: origin,
  }
  const db = { rpc: () => assert.fail('Paused or unconfigured delivery must not claim work') }
  const paused = await handleReminderJob(request, db, (name) => env[name])
  assert.equal(paused.status, 200)
  assert.deepEqual(await paused.json(), { status: 'paused' })

  env.REMINDER_DIGESTS_ENABLED = 'true'
  const noAllowlist = await handleReminderJob(request, db, (name) => env[name])
  assert.equal(noAllowlist.status, 503)
  assert.deepEqual(await noAllowlist.json(), { status: 'configuration_required' })

  env.REMINDER_ALLOWED_RECIPIENTS = ' Approved@Example.Test '
  const idle = await handleReminderJob(
    request,
    {
      rpc(name, args) {
        assert.equal(name, 'claim_reminder_digest')
        assert.deepEqual(args.p_allowed_recipients, ['approved@example.test'])
        return { data: null, error: null }
      },
    },
    (name) => env[name],
  )
  assert.equal(idle.status, 200)
  assert.equal((await idle.json()).accepted, 0)
})

test('a grouped digest lists only this household and skips a retry when the same item runs lower', async () => {
  const owner = await person('Shopping Owner')
  const { id, house_id: houseId } = await household(owner)
  await timeZone(owner, id, 'UTC')
  await consent(owner, id)
  const outsider = await person('Other Owner')
  await add(outsider, (await household(outsider)).house_id, { p_name: 'Other household' })
  await add(owner, houseId, { p_name: 'In stock', p_opening_quantity: '5' })
  await add(owner, houseId, { p_name: 'Salt' })
  await add(owner, houseId, {
    p_name: 'Milk',
    p_unit: 'L',
    p_replenish: true,
    p_minimum: '0.5',
    p_target: '1.5',
  })
  const eggs = await add(owner, houseId, {
    p_name: 'Eggs',
    p_replenish: true,
    p_minimum: '2',
    p_target: '12',
    p_opening_quantity: '2',
  })
  const recipients = [owner.email]
  const now = '2026-12-05T18:00:00Z'
  const delivery = await claimDelivery(now, recipients)
  assert.equal(delivery.payload.subject, 'You have 3 items to restock')
  assert.equal(
    delivery.payload.text.split('\n\nView shopping list:')[0],
    '3 items are on your grocery shopping list.\n\n' +
      'Out of stock\n- Milk — Buy 1.5 L\n- Salt\n\nRunning low\n- Eggs — 2 remaining',
  )
  await finish(now, delivery, { result: 'retry', outcome: 'timeout', acceptanceUncertain: true })
  await movement(owner, houseId, eggs, 'consume', '1')
  assert.deepEqual(await claim('2026-12-05T18:05:00Z', recipients), { status: 'skipped' })
})

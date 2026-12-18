import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

const {
  SUPABASE_TEST_URL: url,
  SUPABASE_TEST_KEY: key,
  SUPABASE_TEST_ADMIN_KEY: adminKey,
} = process.env

if (!url || !key || !adminKey || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
  throw new Error(
    'Set SUPABASE_TEST_URL, SUPABASE_TEST_KEY, and SUPABASE_TEST_ADMIN_KEY for a disposable local Supabase stack.',
  )
}

function client(apiKey) {
  return createClient(url, apiKey, { auth: { persistSession: false } })
}

async function checked(request) {
  const { data, error } = await request
  assert.ifError(error)
  return data
}

async function person(name) {
  const email = `stock-${randomUUID()}@example.com`
  const password = randomUUID()
  const { user } = await checked(
    client(adminKey).auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    }),
  )
  const supabase = client(key)
  await checked(supabase.auth.signInWithPassword({ email, password }))
  return { supabase, id: user.id }
}

async function household(owner) {
  await checked(owner.supabase.rpc('create_household', { p_name: 'Stock tests' }))
  const { house_id } = await checked(
    owner.supabase.from('members').select('house_id').eq('user_id', owner.id).single(),
  )
  return house_id
}

async function productArgs(owner, houseId, overrides = {}) {
  const category = await checked(
    owner.supabase.from('categories').select('id').eq('name', 'Other').single(),
  )
  return {
    p_household_id: houseId,
    p_category_id: category.id,
    p_name: 'Rice',
    p_unit: 'kg',
    p_replenish: false,
    p_opening_quantity: '1.125',
    p_request_id: randomUUID(),
    ...overrides,
  }
}

function history(supabase, productId) {
  return checked(
    supabase
      .from('stock_history')
      .select('old_quantity::text,new_quantity::text,movement_type,user_id,actor_name,created_at')
      .eq('product_id', productId)
      .order('id'),
  )
}

test('positive opening stock records attributed history and retry returns the same product', async () => {
  const owner = await person('Stock Owner')
  const args = await productArgs(owner, await household(owner))
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  assert.equal(await checked(owner.supabase.rpc('create_product_with_stock', args)), id)
  const { quantity, unit_locked } = await checked(
    owner.supabase.from('products').select('quantity::text,unit_locked').eq('id', id).single(),
  )
  assert.equal(quantity, '1.125')
  assert.equal(unit_locked, true)
  const entries = await history(owner.supabase, id)
  assert.equal(entries.length, 1)
  assert.deepEqual(entries[0], {
    old_quantity: '0',
    new_quantity: '1.125',
    movement_type: 'opening',
    user_id: owner.id,
    actor_name: 'Stock Owner',
    created_at: entries[0].created_at,
  })
  assert.ok(Number.isFinite(Date.parse(entries[0].created_at)))
})

async function member(owner) {
  const guest = await person('Stock Member')
  const [invitation] = await checked(owner.supabase.rpc('create_household_invitation'))
  await checked(
    guest.supabase.rpc('redeem_household_invitation', {
      p_token: invitation.token,
    }),
  )
  return guest
}

function movement(houseId, id, type, amount, overrides = {}) {
  return {
    p_household_id: houseId,
    p_product_id: id,
    p_movement_type: type,
    p_amount: amount,
    p_expected_unit: 'each',
    p_request_id: randomUUID(),
    ...overrides,
  }
}

function record(supabase, args) {
  return supabase.rpc('record_stock_movement', args)
}

test('concurrent consumption and restocking use the latest balance, and duplicate restocks apply once', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const args = await productArgs(owner, houseId, {
    p_unit: 'each',
    p_opening_quantity: '5',
  })
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const consume = movement(houseId, id, 'consume', '2')
  const restock = movement(houseId, id, 'restock', '4')

  const [, firstRestock, repeatedRestock] = await Promise.all([
    checked(record(owner.supabase, consume)),
    checked(record(guest.supabase, restock)),
    checked(record(guest.supabase, restock)),
  ])
  assert.equal(firstRestock, repeatedRestock)

  const [opening, first, second, ...extra] = await history(guest.supabase, id)
  assert.deepEqual(extra, [])
  assert.equal(opening.new_quantity, '5')
  assert.equal(first.old_quantity, '5')
  assert.equal(second.old_quantity, first.new_quantity)
  assert.equal(second.new_quantity, '7')
  assert.deepEqual([first, second].map((entry) => entry.movement_type).sort(), [
    'consume',
    'restock',
  ])
  assert.equal([first, second].find((entry) => entry.movement_type === 'restock').user_id, guest.id)

  await checked(record(guest.supabase, { ...restock, p_request_id: randomUUID() }))
  const { quantity } = await checked(
    owner.supabase.from('products').select('quantity::text').eq('id', id).single(),
  )
  assert.equal(quantity, '11')
})

test('concurrent consumption cannot overdraw stock and reports the remaining amount', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, {
        p_unit: 'each',
        p_opening_quantity: '3',
      }),
    ),
  )

  const outcomes = await Promise.all([
    record(owner.supabase, movement(houseId, id, 'consume', '2')),
    record(guest.supabase, movement(houseId, id, 'consume', '2')),
  ])
  const [success, failure] = outcomes.sort(
    (left, right) => Number(!!left.error) - Number(!!right.error),
  )
  assert.equal(success.data, '1')
  assert.equal(failure.error?.code, 'P1802')
  assert.equal(failure.error?.details, '1')
  assert.equal((await history(guest.supabase, id)).length, 2)
})

test('a stale correction requires review even when the balance returned to the original amount', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, {
        p_unit: 'each',
        p_opening_quantity: '5',
      }),
    ),
  )
  const readVersion = () =>
    checked(owner.supabase.from('products').select('stock_version::text').eq('id', id).single())
  const before = await readVersion()
  await checked(record(owner.supabase, movement(houseId, id, 'consume', '2')))
  await checked(record(owner.supabase, movement(houseId, id, 'restock', '2')))

  const correction = movement(houseId, id, 'correction', '0', {
    p_expected_version: before.stock_version,
  })
  const { error } = await record(owner.supabase, correction)
  assert.equal(error?.code, 'P1803')
  assert.equal(error?.details, '5')

  const after = await readVersion()
  const unchanged = movement(houseId, id, 'correction', '5', {
    p_expected_version: after.stock_version,
  })
  assert.equal(await checked(record(owner.supabase, unchanged)), '5')
  assert.equal((await history(owner.supabase, id)).length, 3)

  assert.equal(
    await checked(
      record(owner.supabase, {
        ...correction,
        p_expected_version: after.stock_version,
      }),
    ),
    '0',
  )
  assert.equal(await checked(record(owner.supabase, unchanged)), '5')
  const entries = await history(owner.supabase, id)
  assert.equal(entries.length, 4)
  assert.equal(entries.at(-1).movement_type, 'correction')
  assert.equal(entries.at(-1).new_quantity, '0')
})

test('zero opening stock and rejected quantities leave history untouched', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '0' })
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const { unit_locked } = await checked(
    owner.supabase.from('products').select('unit_locked').eq('id', id).single(),
  )
  assert.equal(unit_locked, false)
  assert.deepEqual(await history(owner.supabase, id), [])

  const rejected = await record(owner.supabase, movement(houseId, id, 'restock', '0.5'))
  assert.equal(rejected.error?.code, '22023')
  assert.deepEqual(await history(owner.supabase, id), [])
  const { error: reused } = await owner.supabase.rpc('create_product_with_stock', {
    ...args,
    p_opening_quantity: '1',
  })
  assert.equal(reused?.code, 'P1801')
  const products = await checked(
    owner.supabase.from('products').select('quantity::text').eq('house_id', houseId),
  )
  assert.deepEqual(products, [{ quantity: '0' }])
})

test('stock history remains attributed after a member leaves and rejects unauthorized reads and writes', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const outsider = await person('Outside Household')
  const otherHouseId = await household(outsider)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '0' }),
    ),
  )

  assert.equal(
    (await record(outsider.supabase, movement(otherHouseId, id, 'restock', '2'))).error?.code,
    '42501',
  )
  assert.deepEqual(await history(outsider.supabase, id), [])

  const restock = movement(houseId, id, 'restock', '2')
  await checked(record(guest.supabase, restock))
  assert.ok((await guest.supabase.from('products').update({ quantity: 50 }).eq('id', id)).error)
  assert.ok(
    (
      await guest.supabase.from('stock_history').insert({
        product_id: id,
        old_quantity: 2,
        new_quantity: 20,
        movement_type: 'restock',
      })
    ).error,
  )

  const membership = await checked(
    guest.supabase.from('members').select('id').eq('user_id', guest.id).single(),
  )
  assert.equal(
    await checked(
      guest.supabase.rpc('change_household_membership', {
        p_membership_id: membership.id,
        p_change: 'leave',
      }),
    ),
    'changed',
  )
  assert.deepEqual(await history(guest.supabase, id), [])
  assert.equal((await record(guest.supabase, restock)).error?.code, '42501')
  const entries = await history(owner.supabase, id)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].actor_name, 'Stock Member')
  assert.equal(entries[0].user_id, guest.id)
})

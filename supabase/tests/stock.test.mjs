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
  return { supabase, id: user.id, credentials: { email, password } }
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

async function readProduct(supabase, id) {
  return checked(
    supabase
      .from('products')
      .select('id,unit,quantity::text,stock_version::text,archived_at')
      .eq('id', id)
      .single(),
  )
}

function archiveRequest(houseId, product, operation, count) {
  return {
    p_household_id: houseId,
    p_product_id: product.id,
    p_operation: operation,
    p_expected_version: product.stock_version,
    p_expected_unit: product.unit,
    p_request_id: randomUUID(),
    ...(count === undefined ? {} : { p_count: count }),
  }
}

function changeArchive(supabase, args) {
  return supabase.rpc('change_product_archive', args)
}

test('a household member can archive a product and still read its identity and history', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '5' }),
    ),
  )
  const product = await readProduct(guest.supabase, id)
  const originalHistory = await history(guest.supabase, id)

  assert.equal(
    await checked(changeArchive(guest.supabase, archiveRequest(houseId, product, 'archive'))),
    'archived',
  )
  const archived = await readProduct(owner.supabase, id)
  assert.equal(archived.id, id)
  assert.equal(archived.quantity, '5')
  assert.ok(Number.isFinite(Date.parse(archived.archived_at)))
  assert.deepEqual(await history(guest.supabase, id), originalHistory)

  const active = await checked(
    owner.supabase.from('products').select('id').eq('id', id).is('archived_at', null),
  )
  assert.deepEqual(active, [])
})

test('archived products reject every stock movement, including a no-op correction', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '5' }),
    ),
  )
  const product = await readProduct(owner.supabase, id)
  await checked(changeArchive(owner.supabase, archiveRequest(houseId, product, 'archive')))
  const archived = await readProduct(owner.supabase, id)

  for (const [type, amount] of [
    ['consume', '1'],
    ['restock', '1'],
    ['correction', '5'],
  ]) {
    const { error } = await record(
      owner.supabase,
      movement(houseId, id, type, amount, {
        p_expected_version: archived.stock_version,
      }),
    )
    assert.equal(error?.code, 'P1902')
  }
  assert.equal((await readProduct(owner.supabase, id)).quantity, '5')
  assert.equal((await history(owner.supabase, id)).length, 1)
})

test('restoring requires a counted amount and corrects stock once while retaining earlier history', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '5' }),
    ),
  )
  const product = await readProduct(owner.supabase, id)
  const archive = archiveRequest(houseId, product, 'archive')
  await checked(changeArchive(guest.supabase, archive))
  const archived = await readProduct(guest.supabase, id)

  const missingCount = await changeArchive(
    guest.supabase,
    archiveRequest(houseId, archived, 'restore'),
  )
  assert.equal(missingCount.error?.code, '22023')
  assert.ok((await readProduct(guest.supabase, id)).archived_at)

  const restore = archiveRequest(houseId, archived, 'restore', '0')
  const results = await Promise.all([
    checked(changeArchive(guest.supabase, restore)),
    checked(changeArchive(guest.supabase, restore)),
  ])
  assert.deepEqual(results, ['restored', 'restored'])

  // A delayed replay of the original archive request cannot archive the restored product.
  assert.equal(await checked(changeArchive(guest.supabase, archive)), 'archived')
  const active = await readProduct(owner.supabase, id)
  assert.equal(active.archived_at, null)
  assert.equal(active.quantity, '0')
  const entries = await history(owner.supabase, id)
  assert.deepEqual(
    entries.map(({ movement_type, old_quantity, new_quantity, user_id }) => [
      movement_type,
      old_quantity,
      new_quantity,
      user_id,
    ]),
    [
      ['opening', '0', '5', owner.id],
      ['correction', '5', '0', guest.id],
    ],
  )

  await checked(changeArchive(owner.supabase, archiveRequest(houseId, active, 'archive')))
  const reArchived = await readProduct(owner.supabase, id)
  const stale = await changeArchive(guest.supabase, { ...restore, p_request_id: randomUUID() })
  assert.equal(stale.error?.code, 'P1901')
  await checked(changeArchive(owner.supabase, archiveRequest(houseId, reArchived, 'restore', '0')))
  assert.equal((await history(owner.supabase, id)).length, 2)
})

test('archive writes are limited to household members and reject a stock snapshot that changed', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const outsider = await person('Other Owner')
  const otherHouseId = await household(outsider)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_unit: 'each', p_opening_quantity: '5' }),
    ),
  )
  const product = await readProduct(owner.supabase, id)
  const archive = archiveRequest(houseId, product, 'archive')

  const foreignHousehold = await changeArchive(outsider.supabase, archive)
  const foreignProduct = await changeArchive(outsider.supabase, {
    ...archive,
    p_household_id: otherHouseId,
  })
  assert.equal(foreignHousehold.error?.code, '42501')
  assert.equal(foreignProduct.error?.code, '42501')
  assert.ok(
    (
      await owner.supabase
        .from('products')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id)
    ).error,
  )

  await checked(record(owner.supabase, movement(houseId, id, 'consume', '1')))
  assert.equal((await changeArchive(owner.supabase, archive)).error?.code, 'P1901')
  const active = await readProduct(owner.supabase, id)
  assert.equal(active.archived_at, null)
  assert.equal(active.quantity, '4')
})

test('a product settings form opened before archive cannot change the archived product', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const { p_category_id } = await productArgs(owner, houseId)
  const id = await checked(
    owner.supabase.rpc(
      'create_product_with_stock',
      await productArgs(owner, houseId, { p_opening_quantity: '0' }),
    ),
  )
  const product = await readProduct(owner.supabase, id)
  await checked(changeArchive(owner.supabase, archiveRequest(houseId, product, 'archive')))

  const edit = await owner.supabase.rpc('save_product', {
    p_household_id: houseId,
    p_product_id: id,
    p_expected_unit: product.unit,
    p_name: 'Updated name',
    p_category_id,
    p_unit: 'g',
    p_replenish: false,
  })
  assert.equal(edit.error?.code, 'P1902')
  assert.equal((await readProduct(owner.supabase, id)).unit, product.unit)
})

test('a Member saves settings and a count correction once and stale edits change neither', async () => {
  const owner = await person('Owner')
  const args = await productArgs(owner, await household(owner))
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const { supabase, id: actor } = await member(owner)
  const edit = {
    p_household_id: args.p_household_id,
    p_product_id: id,
    p_category_id: args.p_category_id,
    p_name: 'Brown rice',
    p_unit: 'kg',
    p_expected_unit: 'kg',
    p_expected_version: '1',
    p_quantity: '0.625',
    p_replenish: true,
    p_minimum: '1',
    p_target: '2',
    p_request_id: randomUUID(),
  }
  const save = (changes = {}) => supabase.rpc('edit_product_with_stock', { ...edit, ...changes })
  await Promise.all([checked(save()), checked(save())])
  const stale = await save({ p_request_id: randomUUID(), p_name: 'Stale', p_quantity: '4' })
  assert.equal(stale.error?.code, 'P1803')
  assert.equal((await save({ p_name: 'Different' })).error?.code, 'P1801')
  const read = () =>
    checked(
      supabase
        .from('products')
        .select('name,quantity,min_quantity,target_quantity,stock_version')
        .eq('id', id)
        .single(),
    )
  const saved = await read()
  assert.equal(saved.name, 'Brown rice')
  assert.equal(saved.quantity, 0.625)
  assert.equal(saved.min_quantity, 1)
  assert.equal(saved.target_quantity, 2)
  const settings = { p_expected_version: String(saved.stock_version), p_request_id: randomUUID() }
  await checked(save({ ...settings, p_name: 'Short grain' }))
  assert.equal((await save({ ...settings, p_request_id: randomUUID() })).error?.code, 'P1803')
  assert.equal((await read()).name, 'Short grain')
  const entries = await history(supabase, id)
  assert.equal(entries.length, 2)
  assert.equal(entries[1].movement_type, 'correction')
  assert.equal(entries[1].old_quantity, '1.125')
  assert.equal(entries[1].new_quantity, '0.625')
  assert.equal(entries[1].user_id, actor)
})

test('one tap consumes the latest remainder once while another member consumes a step', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const tap = () => movement(houseId, id, 'consume', 'step', { p_expected_unit: 'kg' })
  const request = tap()
  await Promise.all([
    checked(record(owner.supabase, tap())),
    checked(record(guest.supabase, request)),
  ])
  await checked(record(guest.supabase, request))
  const [, first, last, ...extra] = await history(owner.supabase, id)
  assert.deepEqual(extra, [])
  assert.equal(Number(first.new_quantity), 0.125)
  assert.equal(Number(last.old_quantity), 0.125)
  assert.equal(Number(last.new_quantity), 0)
  assert.deepEqual(new Set([first.user_id, last.user_id]), new Set([owner.id, guest.id]))
  assert.equal((await record(owner.supabase, tap())).error?.code, 'P1802')
})

test('one tap uses the product unit and rechecks access before replaying a receipt', async () => {
  const owner = await person('Stock Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const requests = []
  for (const [unit, amount] of [
    ['each', '1'],
    ['kg', '1'],
    ['L', '1'],
    ['g', '50'],
    ['mL', '50'],
  ]) {
    const args = await productArgs(owner, houseId, {
      p_name: 'Item ' + unit,
      p_unit: unit,
      p_opening_quantity: '0',
    })
    const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
    const tap = movement(houseId, id, 'restock', 'step', { p_expected_unit: unit })
    requests.push(tap)
    assert.equal(await checked(record(guest.supabase, tap)), amount)
    const consume = { ...tap, p_movement_type: 'consume', p_request_id: randomUUID() }
    assert.equal(await checked(record(guest.supabase, consume)), '0')
    assert.deepEqual(
      (await history(owner.supabase, id)).map((entry) => [
        entry.old_quantity,
        entry.new_quantity,
        entry.movement_type,
        entry.user_id,
      ]),
      [
        ['0', amount, 'restock', guest.id],
        [amount, '0', 'consume', guest.id],
      ],
    )
  }
  const membership = await checked(
    guest.supabase.from('members').select('id').eq('user_id', guest.id).single(),
  )
  await checked(
    guest.supabase.rpc('change_household_membership', {
      p_membership_id: membership.id,
      p_change: 'leave',
    }),
  )
  const tap = requests[0]
  assert.equal((await record(guest.supabase, tap)).error?.code, '42501')
  assert.equal(
    (await record(guest.supabase, { ...tap, p_request_id: randomUUID() })).error?.code,
    '42501',
  )
})

function activity(person, houseId, before) {
  return checked(
    person.supabase.rpc('household_activity', {
      p_household_id: houseId,
      p_before: before,
    }),
  )
}

test('Activity preserves names and actors across edits, retries, archive and lost membership', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  assert.deepEqual(await activity(owner, houseId), [])
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  await checked(owner.supabase.rpc('create_product_with_stock', args))
  const guest = await member(owner)
  const edit = {
    p_household_id: houseId,
    p_product_id: id,
    p_category_id: args.p_category_id,
    p_name: 'Brown rice',
    p_unit: 'kg',
    p_expected_unit: 'kg',
    p_expected_version: '1',
    p_quantity: '0.625',
    p_replenish: false,
    p_request_id: randomUUID(),
  }
  for (let i = 0; i < 2; i++) await checked(guest.supabase.rpc('edit_product_with_stock', edit))
  const archive = archiveRequest(houseId, await readProduct(owner.supabase, id), 'archive')
  await checked(changeArchive(owner.supabase, archive))
  const events = await activity(guest, houseId)
  assert.deepEqual(
    events.map((e) => [e.kind, e.product_name, e.actor_name, e.this_session]),
    [
      ['archive', 'Brown rice', 'Owner', true],
      ['correction', 'Brown rice', 'Stock Member', true],
      ['edit', 'Brown rice', 'Stock Member', true],
      ['added', 'Rice', 'Owner', false],
    ],
  )
  assert.deepEqual(await activity(guest, houseId, events[1].id), events.slice(2))
  assert.equal(events[2].previous_name, 'Rice')
  assert.equal(events[3].new_quantity, '1.125')
  assert.equal(events[1].old_quantity, '1.125')
  assert.equal(events[1].new_quantity, '0.625')
  assert.equal(events[1].unit, 'kg')
  assert.equal((await history(owner.supabase, id)).length, 2)
  const outsider = await person('Other owner')
  await household(outsider)
  assert.deepEqual(await activity(outsider, houseId), [])
  const membership = await checked(
    guest.supabase.from('members').select('id').eq('user_id', guest.id).single(),
  )
  await checked(
    guest.supabase.rpc('change_household_membership', {
      p_membership_id: membership.id,
      p_change: 'leave',
    }),
  )
  assert.deepEqual(await activity(guest, houseId), [])
  assert.equal((await activity(owner, houseId))[1].actor_name, 'Stock Member')
})

test('Activity distinguishes changes to replenishment settings from unchanged saves', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId, { p_opening_quantity: '0' })
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const settings = { min_quantity: '0.5', target_quantity: '2' }
  for (let i = 0; i < 2; i++) {
    await checked(owner.supabase.from('products').update(settings).eq('id', id))
  }
  await checked(owner.supabase.from('products').update({ target_quantity: '3' }).eq('id', id))
  const events = await activity(owner, houseId)
  assert.deepEqual(
    events.map((event) => event.kind),
    ['edit', 'edit', 'added'],
  )
  assert.equal(events[0].previous_target, '2')
  assert.equal(events[0].target, '3')
  assert.equal(events[1].previous_minimum, null)
  assert.equal(events[1].minimum, '0.5')
  assert.equal(events[1].target, '2')
})

test('Activity denies a removed Member access to both latest and older changes', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  await checked(record(owner.supabase, movement(houseId, id, 'consume', '1', { p_expected_unit: 'kg' })))
  const [latest] = await activity(guest, houseId)
  assert.equal((await activity(guest, houseId, latest.id)).length, 1)
  const membership = await checked(
    guest.supabase.from('members').select('id').eq('user_id', guest.id).single(),
  )
  await checked(
    owner.supabase.rpc('change_household_membership', {
      p_membership_id: membership.id,
      p_change: 'remove',
    }),
  )
  assert.deepEqual(await activity(guest, houseId), [])
  assert.deepEqual(await activity(guest, houseId, latest.id), [])
})

async function latest(person, houseId) {
  return checked(
    person.supabase.rpc('latest_pantry_action', { p_household_id: houseId }).maybeSingle(),
  )
}

function undo(person, houseId, token) {
  return checked(
    person.supabase.rpc('undo_pantry_action', { p_household_id: houseId, p_token: token }),
  )
}

test('Undo restores an edit and count together once, and never reopens an earlier action', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const added = await latest(owner, houseId)
  assert.equal(added.kind, 'add')
  const edit = {
    p_household_id: houseId,
    p_product_id: id,
    p_category_id: args.p_category_id,
    p_name: 'Brown rice',
    p_unit: 'kg',
    p_expected_unit: 'kg',
    p_expected_version: '1',
    p_quantity: '0.625',
    p_replenish: true,
    p_minimum: '1',
    p_target: '3',
    p_request_id: randomUUID(),
  }
  await checked(owner.supabase.rpc('edit_product_with_stock', edit))
  const action = await latest(owner, houseId)
  assert.equal(action.kind, 'edit')
  assert.equal(action.old_quantity, '1.125')
  assert.equal(action.new_quantity, '0.625')
  assert.equal(await undo(owner, houseId, added.token), 'unavailable')
  assert.deepEqual(
    await Promise.all([undo(owner, houseId, action.token), undo(owner, houseId, action.token)]),
    ['undone', 'undone'],
  )
  await checked(owner.supabase.rpc('edit_product_with_stock', edit))
  assert.equal((await latest(owner, houseId)).status, 'undone')
  const restored = await checked(
    owner.supabase
      .from('products')
      .select('name,quantity,min_quantity,target_quantity')
      .eq('id', id)
      .single(),
  )
  assert.deepEqual(restored, {
    name: 'Rice',
    quantity: 1.125,
    min_quantity: null,
    target_quantity: null,
  })
  const entries = await history(owner.supabase, id)
  assert.deepEqual(
    entries.map((row) => row.movement_type),
    ['opening', 'correction', 'undo'],
  )
  assert.equal(entries[2].user_id, owner.id)
  assert.equal(entries[2].new_quantity, '1.125')
  assert.deepEqual(
    (await activity(owner, houseId)).slice(0, 2).map((row) => row.kind),
    ['undo_edit', 'undo'],
  )
})

test('Undo restores an unlocked product unit after an edit records its first count', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId, { p_opening_quantity: '0', p_unit: 'each' })
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  await checked(
    owner.supabase.rpc('edit_product_with_stock', {
      p_household_id: houseId,
      p_product_id: id,
      p_category_id: args.p_category_id,
      p_name: 'Rice',
      p_unit: 'kg',
      p_expected_unit: 'each',
      p_expected_version: '0',
      p_quantity: '1.5',
      p_replenish: false,
      p_request_id: randomUUID(),
    }),
  )
  assert.equal(await undo(owner, houseId, (await latest(owner, houseId)).token), 'undone')
  const product = await readProduct(owner.supabase, id)
  assert.equal(product.unit, 'each')
  assert.equal(product.quantity, '0')
  const historyUnits = await checked(
    owner.supabase.from('stock_history').select('unit').eq('product_id', id),
  )
  assert.deepEqual(historyUnits, [{ unit: 'kg' }, { unit: 'kg' }])
})

test('Undo rejects other members, changed sessions, stale versions and dismissed actions', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const { token } = await latest(owner, houseId)
  assert.equal(await undo(guest, houseId, token), 'unavailable')
  assert.equal(await latest(guest, houseId), null)
  const anotherSession = client(key)
  await checked(anotherSession.auth.signInWithPassword(owner.credentials))
  assert.equal(await undo({ supabase: anotherSession }, houseId, token), 'unavailable')
  await checked(guest.supabase.from('products').update({ name: 'Other rice' }).eq('id', id))
  await checked(guest.supabase.from('products').update({ name: 'Rice' }).eq('id', id))
  assert.equal(await undo(owner, houseId, token), 'stale')
  assert.equal((await readProduct(owner.supabase, id)).archived_at, null)
  const tap = movement(houseId, id, 'consume', 'step', { p_expected_unit: 'kg' })
  await checked(record(owner.supabase, tap))
  const current = await latest(owner, houseId)
  await checked(
    owner.supabase.rpc('dismiss_pantry_action', {
      p_household_id: houseId,
      p_token: current.token,
    }),
  )
  await checked(record(owner.supabase, tap))
  assert.equal(await latest(owner, houseId), null)
  assert.equal(await undo(owner, houseId, current.token), 'unavailable')
  assert.equal((await readProduct(owner.supabase, id)).quantity, '0.125')
})

test('Undo archives only the new product, keeps attributed history and revokes access on removal', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const guest = await member(owner)
  const args = await productArgs(owner, houseId)
  const first = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const id = await checked(
    guest.supabase.rpc('create_product_with_stock', {
      ...args,
      p_name: 'Flour',
      p_request_id: randomUUID(),
    }),
  )
  const added = await latest(guest, houseId)
  assert.equal(await undo(guest, houseId, added.token), 'undone')
  assert.ok((await readProduct(owner.supabase, id)).archived_at)
  assert.equal((await readProduct(owner.supabase, first)).quantity, '1.125')
  assert.deepEqual(
    (await history(owner.supabase, id)).map((e) => [e.movement_type, e.user_id]),
    [
      ['opening', guest.id],
      ['undo', guest.id],
    ],
  )
  assert.equal((await activity(owner, houseId))[0].kind, 'undo_add')
  const tap = movement(houseId, first, 'restock', 'step', { p_expected_unit: 'kg' })
  await checked(record(guest.supabase, tap))
  const action = await latest(guest, houseId)
  const membership = await checked(
    guest.supabase.from('members').select('id').eq('user_id', guest.id).single(),
  )
  await checked(
    owner.supabase.rpc('change_household_membership', {
      p_membership_id: membership.id,
      p_change: 'remove',
    }),
  )
  assert.equal(await undo(guest, houseId, action.token), 'unavailable')
  assert.equal((await readProduct(owner.supabase, first)).quantity, '2.125')
})

test('revoked sessions and former members cannot create, edit or step stock', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId)
  const id = await checked(owner.supabase.rpc('create_product_with_stock', args))
  const original = await readProduct(owner.supabase, id)
  const entries = await history(owner.supabase, id)
  for (const revoke of [true, false]) {
    const guest = await member(owner)
    const { supabase } = guest
    if (revoke) {
      const { session } = await checked(supabase.auth.getSession())
      assert.ifError(
        (await client(adminKey).auth.admin.signOut(session.access_token, 'local')).error,
      )
    } else {
      const membership = await checked(
        supabase.from('members').select('id').eq('user_id', guest.id).single(),
      )
      await checked(
        supabase.rpc('change_household_membership', {
          p_membership_id: membership.id,
          p_change: 'leave',
        }),
      )
    }
    const results = [
      await supabase.rpc('create_product_with_stock', {
        ...args,
        p_name: 'Extra',
        p_request_id: randomUUID(),
      }),
      await supabase.rpc('edit_product_with_stock', {
        p_household_id: houseId,
        p_product_id: id,
        p_name: 'New name',
        p_category_id: args.p_category_id,
        p_unit: 'kg',
        p_expected_unit: 'kg',
        p_expected_version: original.stock_version,
        p_quantity: '4',
        p_replenish: false,
        p_request_id: randomUUID(),
      }),
      await record(supabase, movement(houseId, id, 'consume', 'step', { p_expected_unit: 'kg' })),
    ]
    for (const { error } of results) {
      assert.equal(error?.code, '42501')
      if (revoke) assert.equal(error.message, 'A current sign-in is required')
    }
    assert.deepEqual(
      await checked(owner.supabase.from('products').select('id,name').eq('house_id', houseId)),
      [{ id, name: 'Rice' }],
    )
    assert.deepEqual(await readProduct(owner.supabase, id), original)
    assert.deepEqual(await history(owner.supabase, id), entries)
  }
})

test('foreign and unassigned accounts cannot read, archive, overwrite or undo a Product', async () => {
  const owner = await person('Owner')
  const houseId = await household(owner)
  const args = await productArgs(owner, houseId, {
    p_replenish: true,
    p_minimum: '2',
    p_target: '3',
  })
  const db = owner.supabase
  const id = await checked(db.rpc('create_product_with_stock', args))
  const product = await readProduct(db, id)
  const entries = await history(db, id)
  const action = await latest(owner, houseId)
  const outsider = await person('Other Owner')
  const otherHouse = await household(outsider)
  assert.equal((await checked(db.from('shopping_list').select('id').eq('id', id))).length, 1)
  for (const account of [outsider, await person('No membership')]) {
    const client = account.supabase
    assert.equal(
      (await checked(client.from('products').update({ name: 'Denied' }).eq('id', id).select('id')))
        .length,
      0,
    )
    assert.equal(
      (await client.from('products').update({ quantity: 10 }).eq('id', id)).error?.code,
      '42501',
    )
    for (const table of ['products', 'shopping_list', 'stock_history']) {
      const rows = await checked(
        client
          .from(table)
          .select('id')
          .eq(table === 'stock_history' ? 'product_id' : 'id', id),
      )
      assert.equal(rows.length, 0)
    }
    for (const rpc of ['household_activity', 'list_household_members', 'latest_pantry_action']) {
      assert.equal((await checked(client.rpc(rpc, { p_household_id: houseId }))).length, 0)
    }
    assert.equal(await undo(account, houseId, action.token), 'unavailable')
    await checked(
      client.rpc('dismiss_pantry_action', { p_household_id: houseId, p_token: action.token }),
    )
    assert.ok((await latest(owner, houseId))?.token === action.token)
    for (const scope of [houseId, otherHouse]) {
      const edit = await client.rpc('edit_product_with_stock', {
        p_household_id: scope,
        p_product_id: id,
        p_category_id: args.p_category_id,
        p_name: 'Other',
        p_unit: 'kg',
        p_expected_unit: 'kg',
        p_expected_version: product.stock_version,
        p_quantity: '4',
        p_replenish: false,
        p_request_id: randomUUID(),
      })
      assert.equal(edit.error?.code, '42501')
      assert.equal(
        (await changeArchive(client, archiveRequest(scope, product, 'archive'))).error?.code,
        '42501',
      )
      assert.equal(
        (await record(client, movement(scope, id, 'restock', '1', { p_expected_unit: 'kg' }))).error
          ?.code,
        '42501',
      )
      const overwrite = await client.rpc('save_product', {
        p_household_id: scope,
        p_product_id: id,
        p_name: 'Changed',
        p_unit: 'kg',
        p_expected_unit: 'kg',
        p_category_id: args.p_category_id,
        p_replenish: false,
      })
      assert.equal(overwrite.error?.code, '42501')
    }
    assert.deepEqual(await readProduct(db, id), product)
    assert.deepEqual(await history(db, id), entries)
    assert.equal(
      (await checked(db.from('products').select('name').eq('id', id).single())).name,
      'Rice',
    )
    assert.ok((await latest(owner, houseId))?.token === action.token)
  }
})

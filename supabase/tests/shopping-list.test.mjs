import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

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

async function checked(request) {
  const { data, error } = await request
  assert.ifError(error)
  return data
}

async function person(name) {
  const { supabase, cookie } = await confirmedSession({ url, key, adminKey }, name)

  return {
    supabase,
    async page(path) {
      const response = await fetch(new URL(path, app), { headers: { cookie: cookie() } })
      assert.equal(response.status, 200)
      const { pathname, search } = new URL(response.url)
      assert.equal(pathname + search, path)
      return response.text()
    },
  }
}

async function household({ supabase }) {
  await checked(supabase.rpc('create_household', { p_name: 'Shopping tests' }))
  const { house_id } = await checked(supabase.from('members').select('house_id').single())
  return house_id
}

async function add({ supabase }, houseId, name, category, stock) {
  const { id } = await checked(
    supabase.from('categories').select('id').eq('name', category).single(),
  )
  return checked(
    supabase.rpc('create_product_with_stock', {
      p_household_id: houseId,
      p_category_id: id,
      p_name: name,
      p_unit: 'each',
      p_replenish: false,
      p_opening_quantity: '0',
      p_request_id: randomUUID(),
      ...stock,
    }),
  )
}

test('pantry navigation follows the signed-in household across sections and direct links', async () => {
  const owner = await person('Pantry Owner')
  const houseId = await household(owner)
  const inventory = await owner.page('/inventory')
  assert.ok(inventory.includes('My Pantry'), 'Expected the pantry header')
  assert.ok(inventory.includes('Shopping tests') && inventory.includes('>PO<'))
  assert.ok(inventory.includes('Shopping list (0)'))
  assert.ok(/<a [^>]*aria-current="page"[^>]*>Inventory<\/a>/.test(inventory))

  const id = await add(owner, houseId, 'Test bread', 'Bread & bakery')
  const purchase = await owner.page(`/shopping-list?restock=${id}`)
  assert.ok(/<a [^>]*aria-current="page"[^>]*>Shopping list/.test(purchase))
  assert.ok(purchase.includes('Shopping list (1)'))
  assert.ok(purchase.includes('href="/"') && purchase.includes('href="/inventory"'))
  assert.ok(purchase.includes('Refresh household') && purchase.includes('Installation help'))
})

test('the dashboard links household members to the number of products on their shopping list', async () => {
  const owner = await person('Shopping Owner')
  const member = await person('Shopping Member')
  const outsider = await person('Shopping Outsider')
  const houseId = await household(owner)
  const otherHouseId = await household(outsider)
  const [invitation] = await checked(owner.supabase.rpc('create_household_invitation'))
  await checked(
    member.supabase.rpc('redeem_household_invitation', {
      p_token: invitation.token,
    }),
  )
  await add(owner, houseId, 'Shopping Rice', 'Other')
  await add(owner, houseId, 'Shopping Beans', 'Other', {
    p_opening_quantity: '1',
  })
  await add(outsider, otherHouseId, 'Unrelated Shopping Cereal', 'Other')

  const dashboard = await member.page('/')
  assert.ok(
    /<a [^>]*aria-label="Shopping list \(1\)"[^>]*href="\/shopping-list"/.test(dashboard),
    'Expected a shopping-list link with one item',
  )
})

test('the shopping list groups eligible products and recalculates after confirmed purchases', async () => {
  const owner = await person('Shopping Owner')
  const houseId = await household(owner)
  const oil = await add(owner, houseId, 'Shopping Oil', 'Other', {
    p_unit: 'L',
    p_opening_quantity: '0.25',
    p_replenish: true,
    p_minimum: '0.25',
    p_target: '1',
  })
  await add(owner, houseId, 'Shopping Nuts', 'Other')
  await add(owner, houseId, 'Shopping Juice', 'Drinks')
  const archived = await add(owner, houseId, 'Archived Shopping Food', 'Other')
  await checked(
    owner.supabase.rpc('change_product_archive', {
      p_household_id: houseId,
      p_product_id: archived,
      p_operation: 'archive',
      p_expected_unit: 'each',
      p_expected_version: '0',
      p_request_id: randomUUID(),
    }),
  )

  const list = await owner.page('/shopping-list')
  assert.match(list, /<h2[^>]*>Drinks<\/h2>[\s\S]*Shopping Juice[\s\S]*<h2[^>]*>Other<\/h2>/)
  assert.match(list, /<h2[^>]*>Other<\/h2>/)
  assert.match(
    list,
    /Shopping Nuts[\s\S]*Out of stock[\s\S]*Shopping Oil[\s\S]*Suggested purchase: 0\.75 L/,
  )
  assert.doesNotMatch(list, /Archived Shopping Food/)

  const purchase = await owner.page(`/shopping-list?restock=${oil}`)
  assert.match(purchase, /Amount bought \(L\)/)
  assert.match(purchase, /Confirm restock/)
  assert.match(await owner.page('/shopping-list'), /Suggested purchase: 0\.75 L/)

  await checked(
    owner.supabase.rpc('record_stock_movement', {
      p_household_id: houseId,
      p_product_id: oil,
      p_movement_type: 'restock',
      p_amount: '0.125',
      p_expected_unit: 'L',
      p_request_id: randomUUID(),
    }),
  )
  const updated = await owner.page('/shopping-list')
  assert.doesNotMatch(updated, /Shopping Oil/)
  assert.match(updated, /Shopping Nuts/)
  assert.match(await owner.page('/'), /Shopping list \(2\)/)

  const category = await checked(
    owner.supabase.from('categories').select('id').eq('name', 'Other').single(),
  )
  await checked(
    owner.supabase.rpc('save_product', {
      p_household_id: houseId,
      p_product_id: oil,
      p_name: 'Shopping Oil',
      p_category_id: category.id,
      p_unit: 'L',
      p_expected_unit: 'L',
      p_replenish: true,
      p_minimum: '0.5',
      p_target: '1',
    }),
  )
  assert.match(
    await owner.page('/shopping-list'),
    /Shopping Oil[\s\S]*Suggested purchase: 0\.625 L/,
  )
  assert.match(await owner.page('/'), /Shopping list \(3\)/)
})

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { routeName } from '../../scripts/profile/metrics.mjs'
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

async function restock({ supabase }, houseId, productId, amount, unit) {
  await checked(
    supabase.rpc('record_stock_movement', {
      p_household_id: houseId,
      p_product_id: productId,
      p_movement_type: 'restock',
      p_amount: amount,
      p_expected_unit: unit,
      p_request_id: randomUUID(),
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

test('active inventory counts each eligible product once and distinguishes zero from low stock', async () => {
  const owner = await person('Inventory Owner')
  const houseId = await household(owner)
  const inventory = async () => (await owner.page('/inventory')).replaceAll('<!-- -->', '')
  const empty = await inventory()
  assert.ok(empty.includes('aria-label="Grid view"'))
  assert.ok(empty.includes('Your inventory is empty.'))
  assert.ok(empty.includes('0 products · 0 need restocking'))

  const settings = { p_replenish: true, p_minimum: '1', p_target: '3' }
  await add(owner, houseId, 'Eggs', 'Dairy & eggs', settings)
  await add(owner, houseId, 'Olive oil', 'Pantry', {
    ...settings,
    p_unit: 'L',
    p_opening_quantity: '0.125',
  })
  await add(owner, houseId, 'Bananas', 'Fruit & vegetables', {
    ...settings,
    p_opening_quantity: '1',
  })
  await add(owner, houseId, 'Coffee beans', 'Pantry', { p_opening_quantity: '1' })
  await add(owner, houseId, 'Spaghetti', 'Pantry', { ...settings, p_opening_quantity: '2' })
  await add(owner, houseId, 'Mystery item', 'Other')

  const html = await inventory()
  assert.ok(html.includes('6 products · 4 need restocking'))
  assert.ok(html.includes('Shopping list (4)'))
  const rows = html.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) ?? []
  assert.equal(rows.length, 6)
  for (const [name, status] of [
    ['Eggs', 'Out of stock'],
    ['Mystery item', 'Out of stock'],
    ['Bananas', 'Running low'],
    ['Olive oil', 'Running low'],
    ['Coffee beans', 'In stock'],
    ['Spaghetti', 'In stock'],
  ]) {
    assert.ok(
      rows.some((row) => row.includes(name) && row.includes(status)),
      name,
    )
  }
  assert.ok(rows.some((row) => row.includes('Olive oil') && row.includes('0.125 L')))
  assert.ok(rows.some((row) => row.includes('Eggs') && row.includes('eggs.webp')))
  assert.ok(rows.some((row) => row.includes('Mystery item') && !row.includes('<img')))
})

test('both lists offer search and categories while only inventory shows full stock counts', async () => {
  const owner = await person('Filter Owner')
  const houseId = await household(owner)
  await add(owner, houseId, 'Whole milk', 'Dairy & eggs')
  await add(owner, houseId, 'Oat milk', 'Drinks', { p_opening_quantity: '2' })
  const inventory = (await owner.page('/inventory')).replaceAll('<!-- -->', '')
  const shopping = (await owner.page('/shopping-list')).replaceAll('<!-- -->', '')
  for (const html of [inventory, shopping]) {
    assert.ok(html.includes('aria-label="Search products"'))
    assert.ok(html.includes('aria-label="Category"'))
    for (const [view, pressed] of [
      ['List', true],
      ['Grid', false],
    ]) {
      const control = html
        .match(/<button[^>]*>/g)
        ?.find((tag) => tag.includes(`aria-label="${view} view"`))
      assert.ok(control?.includes(`aria-pressed="${pressed}"`), view)
    }
    assert.ok(/<option[^>]*>Dairy &amp; eggs<\/option>/.test(html))
  }
  assert.ok(inventory.includes('aria-label="All products (2)"'))
  assert.ok(inventory.includes('aria-label="In stock (1)"'))
  assert.ok(inventory.includes('aria-label="Running low (0)"'))
  assert.ok(inventory.includes('aria-label="Out of stock (1)"'))
  assert.ok(!shopping.includes('aria-label="All products'))
  const rows = shopping.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) ?? []
  assert.equal(rows.length, 1)
  assert.match(rows[0], /Whole milk/)
  assert.doesNotMatch(rows[0], /Oat milk/)
})

test('the dashboard links household members to the number of products on their shopping list', async () => {
  const owner = await person('Shopping Owner')
  const member = await person('Shopping Member')
  const outsider = await person('Shopping Outsider')
  const houseId = await household(owner)
  const otherHouseId = await household(outsider)
  await joinHousehold(owner, member)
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

test('a fully stocked shopping list shows zero counts and a way back to inventory', async () => {
  const owner = await person('Stocked Owner')
  const houseId = await household(owner)
  await add(owner, houseId, 'Eggs', 'Dairy & eggs', { p_opening_quantity: '6' })
  const html = (await owner.page('/shopping-list')).replaceAll('<!-- -->', '')
  assert.ok(html.includes('All stocked up'))
  assert.ok(html.includes('Shopping list (0)'))
  assert.ok(html.includes('0 products · 0 out of stock · 0 running low'))
  assert.ok(/href="\/inventory"[^>]*>View inventory/.test(html))
})

test('shopping rows distinguish missing targets and update after a partial purchase', async () => {
  const owner = await person('Shopping Member')
  const houseId = await household(owner)
  const milk = await add(owner, houseId, 'Whole milk', 'Dairy & eggs', {
    p_unit: 'L',
    p_replenish: true,
    p_minimum: '0.5',
    p_target: '2',
  })
  await add(owner, houseId, 'Loose tea', 'Other')
  const list = async () => (await owner.page('/shopping-list')).replaceAll('<!-- -->', '')
  const before = await list()
  assert.ok(before.includes('2 products · 2 out of stock · 0 running low'))
  const rows = before.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) ?? []
  assert.equal(rows.length, 2)
  const [dairy, other] = rows
  assert.ok(dairy.includes('Whole milk') && dairy.includes('milk.webp'))
  assert.ok(dairy.includes('0 L left') && dairy.includes('Suggested purchase: 2 L'))
  assert.ok(dairy.includes('Out of stock') && dairy.includes(`?restock=${milk}`))
  assert.ok(other.includes('Loose tea') && other.includes('0 each left'))
  assert.ok(other.includes('Out of stock') && !other.includes('Suggested purchase'))
  assert.ok(!other.includes('<img'))

  await restock(owner, houseId, milk, '0.5', 'L')
  const after = await list()
  assert.ok(after.includes('Shopping list (2)'))
  assert.ok(after.includes('2 products · 1 out of stock · 1 running low'))
  assert.ok(after.includes('Running low') && after.includes('0.5 L left'))
  assert.ok(after.includes('Suggested purchase: 1.5 L'))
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

  const active = (await owner.page('/inventory')).replaceAll('<!-- -->', '')
  assert.ok(active.includes('3 products · 3 need restocking'))
  assert.ok(!active.includes('Archived Shopping Food'))
  const archive = await owner.page('/inventory?archived=1')
  assert.ok(archive.includes('View archived product Archived Shopping Food'))
  assert.ok(archive.includes('Shopping list (3)'))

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
  assert.match(purchase, /Confirm purchase/)
  assert.match(await owner.page('/shopping-list'), /Suggested purchase: 0\.75 L/)

  await restock(owner, houseId, oil, '0.125', 'L')
  const updated = await owner.page('/shopping-list')
  const rows = updated.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) ?? []
  assert.equal(rows.length, 2)
  assert.doesNotMatch(rows.join(''), /Shopping Oil/)
  assert.match(rows.join(''), /Shopping Nuts/)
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

const chromeOnly = {
  skip: process.env.CHECK_CHROME !== '1' && 'Set CHECK_CHROME=1 with Chrome installed',
}

async function joinHousehold(owner, member) {
  const [invitation] = await checked(owner.supabase.rpc('create_household_invitation'))
  await checked(
    member.supabase.rpc('redeem_household_invitation', {
      p_token: invitation.token,
    }),
  )
}

async function pantryBrowser(t, asOwner = false) {
  const { chromium } = await import('playwright-core')
  const owner = await confirmedSession({ url, key, adminKey }, 'Filter Tester')
  const houseId = await household(owner)
  const member = await confirmedSession({ url, key, adminKey }, 'Pantry Member')
  await joinHousehold(owner, member)
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } })
  page.setDefaultTimeout(10000)
  await signInBrowser(page, asOwner ? owner : member)
  return { page, owner, member, houseId }
}

async function signInBrowser(page, member) {
  await page.context().addCookies(
    member
      .cookie()
      .split('; ')
      .map((pair) => {
        const split = pair.indexOf('=')
        return {
          name: pair.slice(0, split),
          value: pair.slice(split + 1),
          url: app,
        }
      }),
  )
}

async function pantryResponseGate(t) {
  const { createServer, request } = await import('node:http')
  let hold
  // Forward real Next responses. For documents, send the public shell first.
  // For links, let Next use its prefetched shell while the dynamic fetch waits.
  const proxy = createServer((req, res) => {
    const headers = { ...req.headers, 'accept-encoding': 'identity' }
    const upstream = request(app, { path: req.url, headers }, async (response) => {
      res.writeHead(response.statusCode, response.headers)
      const gate = hold
      if (!gate || req.headers['next-router-prefetch'] || req.url.split('?')[0] !== gate.path)
        return response.pipe(res)
      gate.paused.resolve()
      if (req.headers.accept?.includes('text/html')) {
        response.setEncoding('utf8')
        let html = ''
        for await (const chunk of response) html += chunk
        const footer = html.indexOf('</footer>')
        if (footer < 0) return res.end(html)
        const end = footer + '</footer>'.length
        res.write(html.slice(0, end))
        await gate.promise
        res.end(html.slice(end))
      } else {
        await gate.promise
        response.pipe(res)
      }
    })
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    hold?.resolve()
    proxy.close()
    proxy.closeAllConnections()
  })
  return {
    origin: 'http://127.0.0.1:' + proxy.address().port,
    pause(path) {
      hold = { path, paused: Promise.withResolvers(), ...Promise.withResolvers() }
    },
    paused: () => hold.paused.promise,
    async release() {
      await hold.paused.promise
      hold.resolve()
      hold = null
    },
  }
}

test(
  'pantry loading stays public and accessible until each destination is ready',
  { ...chromeOnly, timeout: 90000 },
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Private beans', 'Pantry', { p_opening_quantity: '1' })
    const gate = await pantryResponseGate(t)
    const routes = [
      ['/inventory', 'inventory', 'Kitchen inventory'],
      ['/shopping-list', 'shopping list', 'Shopping list'],
      ['/activity', 'activity', 'Activity'],
      ['/', 'your dashboard', 'Shopping tests'],
    ]
    await page.addInitScript(() => {
      window.flashes = new Set()
      let painted = false
      const visible = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      function frame() {
        if (document.body && (painted || document.body.innerText.trim())) {
          painted = true
          const color = getComputedStyle(document.body).backgroundColor
          if (color !== 'rgb(251, 250, 247)') window.flashes.add(color)
          if (document.documentElement.scrollWidth > innerWidth) window.flashes.add('overflow')
          const brands = document.body.innerText.match(/My Pantry/g) ?? []
          if (brands.length !== 1) window.flashes.add('visible brands: ' + brands.length)
          const status = [...document.querySelectorAll('[role=status]')].find(
            (el) => visible(el) && el.textContent.startsWith('Loading '),
          )
          const headers = [...document.querySelectorAll('header')].filter(visible)
          if (headers.length > 1 || (!status && !headers.length))
            window.flashes.add('unexpected header')
          if (status) {
            const box = status.getBoundingClientRect()
            const hero = status.parentElement.getBoundingClientRect()
            if (
              box.left < hero.left ||
              box.right > hero.right ||
              box.bottom > hero.bottom ||
              status.scrollWidth > status.clientWidth
            )
              window.flashes.add('clipped status')
          }
        }
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    for (const width of [320, 1366]) {
      await page.setViewportSize({ width, height: 800 })
      for (const colorScheme of ['dark', 'light']) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        for (const direct of [true, false]) {
          for (const [path, destination, title] of routes) {
            gate.pause(path)
            if (direct) await page.goto(gate.origin + path, { waitUntil: 'commit' })
            else await page.locator(`header a[href="${path}"]:visible`).click()
            const status = page.getByRole('status')
            await status.filter({ hasText: 'Loading ' + destination + '…' }).waitFor()
            assert.deepEqual(await page.evaluate(() => [...window.flashes]), [])
            assert.equal(await status.count(), 1)
            assert.equal(await status.innerText(), 'Loading ' + destination + '…')
            assert.equal(await page.locator('main:visible').count(), 0)
            assert.equal(await page.locator('header:visible').count(), direct ? 0 : 1)
            if (!direct) {
              assert.equal(await page.locator('header [aria-busy=true]').getAttribute('href'), path)
              assert.equal(await page.locator('header [aria-current]').count(), 0)
            }
            assert.doesNotMatch(
              await page.locator('body').innerText(),
              /Private beans|Shopping tests|Pantry Member|\d/,
            )
            assert.equal(
              await page
                .locator(
                  'a:visible:not(header a),button:visible,input:visible,[tabindex="0"]:visible',
                )
                .count(),
              0,
            )
            assert.ok(await page.locator('div[aria-hidden="true"]:visible').count())
            assert.equal(
              await page
                .locator('div[aria-hidden="true"]:visible')
                .evaluateAll(
                  (nodes) => nodes.flatMap((node) => node.getAnimations({ subtree: true })).length,
                ),
              0,
            )
            await gate.release()
            await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor()
            await page.waitForLoadState('networkidle')
            assert.equal(new URL(page.url()).pathname, path)
            assert.equal(await page.locator('header:visible').count(), 1)
            assert.equal(await page.getByText('Loading ' + destination + '…').count(), 0)
            assert.deepEqual(await page.evaluate(() => [...window.flashes]), [])
          }
        }
      }
    }
  },
)

test(
  'pantry navigation survives an interrupted destination and history changes',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Beans', 'Pantry')
    const gate = await pantryResponseGate(t)
    for (const width of [320, 1366]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(gate.origin + '/inventory', { waitUntil: 'networkidle' })
      const header = page.getByRole('banner')
      const link = (path) => header.locator(`a[href="${path}"]`)
      const current = async (path) => {
        await link(path).and(page.locator('[aria-current="page"]')).waitFor()
        assert.equal(await header.locator('[aria-busy=true]').count(), 0)
        assert.equal(await header.count(), 1)
        assert.equal(new URL(page.url()).pathname, path)
      }
      await current('/inventory')
      const nav = await page.getByRole('navigation', { name: 'Household' }).elementHandle()
      const before = await nav.boundingBox()
      gate.pause('/activity')
      await link('/activity').press('Enter')
      await page.getByText('Loading activity…').waitFor()
      assert.ok(await nav.isVisible(), 'The original navigation must stay mounted')
      assert.deepEqual(await nav.boundingBox(), before)
      assert.ok(await link('/activity').evaluate((el) => el === document.activeElement))
      assert.equal(await link('/activity').getAttribute('aria-busy'), 'true')
      assert.equal(await link('/activity').getAttribute('aria-current'), null)
      await link('/shopping-list').press('Enter')
      await page.getByRole('button', { name: 'Bought Beans' }).waitFor()
      await current('/shopping-list')
      await gate.release()
      await page.waitForLoadState('networkidle')
      await current('/shopping-list')
      assert.ok(await nav.isVisible())
      await link('/').click()
      await current('/')
      await page.goBack()
      await current('/shopping-list')
      await page.goForward()
      await current('/')
    }
  },
)

test(
  'pantry navigation rechecks membership if focus returns during a slow response',
  chromeOnly,
  async (t) => {
    const { page, owner, member } = await pantryBrowser(t)
    const gate = await pantryResponseGate(t)
    await page.goto(gate.origin + '/inventory', { waitUntil: 'networkidle' })
    gate.pause('/activity')
    await page.getByRole('link', { name: 'Activity', exact: true }).click()
    await page.getByText('Loading activity…').waitFor()
    await gate.paused()
    await changeMembership(owner, member, 'remove')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await gate.release()
    await page.getByRole('heading', { name: 'Create a household' }).waitFor()
    assert.equal(await page.getByRole('banner').count(), 0)
  },
)

test('pantry navigation hides household information during sign-out', chromeOnly, async (t) => {
  const { page } = await pantryBrowser(t)
  await page.goto(app, { waitUntil: 'networkidle' })
  const release = Promise.withResolvers()
  await page.route('**/*', async (route) => {
    if (route.request().method() === 'POST') await release.promise
    await route.continue()
  })
  await page.getByRole('button', { name: 'Manage', exact: true }).click()
  const { button } = managementDialog(page)
  await button('Account').click()
  await button('Logout').click()
  await button('Signing out…').waitFor()
  assert.equal(await page.locator('header:visible').count(), 0)
  release.resolve()
  await page.waitForURL(/\/login/)
})

test(
  'pantry navigation recovers from a failed destination fetch without stale selection',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t)
    await page.goto(app + '/inventory', { waitUntil: 'networkidle' })
    let failed = false
    await page.route('**/activity*', async (route) => {
      const headers = route.request().headers()
      if (!failed && headers.rsc && !headers['next-router-prefetch']) {
        failed = true
        return route.abort()
      }
      await route.continue()
    })
    await page.locator('header a[href="/activity"]').click()
    // Next recovers a failed RSC request with a document navigation.
    await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor()
    assert.ok(failed)
    assert.equal(await page.locator('header:visible').count(), 1)
    assert.equal(await page.locator('header [aria-current=page]').getAttribute('href'), '/activity')
    assert.equal(await page.locator('header [aria-busy=true]').count(), 0)
  },
)

test('pantry navigation marks a destination before its shell arrives', chromeOnly, async (t) => {
  const { page } = await pantryBrowser(t)
  const release = Promise.withResolvers()
  await page.route('**/activity*', async (route) => {
    await release.promise
    await route.continue()
  })
  await page.goto(app + '/inventory')
  const link = page.locator('header a[href="/activity"]')
  await link.click()
  try {
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('header a[href="/activity"]'))
          .textDecorationStyle === 'dotted',
      null,
      { timeout: 3000 },
    )
  } finally {
    release.resolve()
  }
  await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor()
  assert.equal(await link.getAttribute('aria-current'), 'page')
})

test(
  'pantry navigation restores a private settings draft only after rechecking access',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t, true)
    const gate = await pantryResponseGate(t)
    await page.goto(gate.origin + '/inventory', { waitUntil: 'networkidle' })
    const opener = page.getByRole('button', { name: /Household settings/ })
    await opener.click()
    const name = page.getByRole('dialog').getByLabel('Household name')
    await name.fill('Unsubmitted name')
    gate.pause('/household-access')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.getByText('Checking household access…').waitFor()
    assert.equal(await page.getByRole('banner').count(), 0)
    assert.equal(await page.getByRole('dialog').count(), 0)
    await gate.release()
    await name.waitFor({ timeout: 4000 })
    assert.equal(await name.inputValue(), 'Unsubmitted name')
    await page.keyboard.press('Escape')
    assert.ok(await opener.evaluate((el) => document.activeElement === el))
  },
)

test('members can combine filters and reset them across pantry sections', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  await page.goto(new URL('/inventory', app).href)
  await page.getByText('Your inventory is empty.').waitFor()
  const low = {
    p_opening_quantity: '1',
    p_replenish: true,
    p_minimum: '1',
    p_target: '3',
  }
  await add(owner, houseId, 'Whole milk', 'Dairy & eggs', low)
  await add(owner, houseId, 'Eggs', 'Dairy & eggs', low)
  await add(owner, houseId, 'Chocolate milk', 'Dairy & eggs')
  await add(owner, houseId, 'Oat milk', 'Drinks')
  await page.reload({ waitUntil: 'networkidle' })
  const search = page.getByRole('searchbox')
  const category = page.getByRole('combobox', { name: 'Category' })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const rows = page.getByRole('listitem')
  const nav = page.getByRole('navigation', { name: 'Household' })
  await search.fill('  MILk  ')
  assert.equal(await rows.count(), 3)
  await category.selectOption({ label: 'Dairy & eggs' })
  assert.equal(await rows.count(), 2)
  await button('List view').focus()
  for (const name of ['All products (4)', 'In stock (0)', 'Running low (2)', 'Out of stock (2)']) {
    await page.keyboard.press('Tab')
    assert.ok(
      await button(name).evaluate(
        (el) => el === document.activeElement && el.scrollWidth <= el.clientWidth + 1,
      ),
    )
    await page.keyboard.press('Space')
    assert.equal(await button(name).getAttribute('aria-pressed'), 'true')
  }
  assert.equal(await rows.count(), 1)
  await rows.getByText('Chocolate milk').waitFor()
  await button('In stock (0)').click()
  await page.getByRole('heading', { name: 'No matching products' }).waitFor()
  await button('Clear filters').click()
  assert.equal(await rows.count(), 4)
  assert.equal(await search.inputValue(), '')
  assert.equal(await category.inputValue(), '')
  await search.fill('eggs')
  await nav.getByRole('link', { name: 'Shopping list (4)' }).click()
  await page.waitForURL('**/shopping-list')
  assert.equal(await search.inputValue(), '')
  await search.fill('milk')
  await category.selectOption({ label: 'Drinks' })
  assert.equal(await rows.count(), 1)
  await rows.getByText('Oat milk').waitFor()
  await nav.getByRole('link', { name: 'Inventory' }).click()
  await page.waitForURL('**/inventory')
  assert.equal(await search.inputValue(), '')
  assert.equal(await rows.count(), 4)
})

test(
  'members can change view without losing filtered products and carry it between sections',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const longName = 'Milk' + 'x'.repeat(65)
    await add(owner, houseId, longName, 'Dairy & eggs')
    await add(owner, houseId, 'Whole milk', 'Dairy & eggs')
    await add(owner, houseId, 'Eggs', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, {
      waitUntil: 'networkidle',
    })
    const grid = page.getByRole('button', { name: 'Grid view' })
    const list = page.getByRole('button', { name: 'List view' })
    const rows = page.getByRole('listitem')
    const search = page.getByRole('searchbox')
    await search.fill('milk')
    const before = await rows.allTextContents()
    assert.equal(before.length, 2)
    await grid.press('Space')
    assert.equal(await grid.getAttribute('aria-pressed'), 'true')
    assert.equal(await list.getAttribute('aria-pressed'), 'false')
    assert.deepEqual(await rows.allTextContents(), before)
    async function checkMobileControls() {
      const fallback = rows.filter({ hasText: longName }).locator('svg:not(a svg, button svg)')
      assert.ok(await fallback.isVisible())
      for (const control of [grid, list, ...(await rows.getByRole('link').all())]) {
        const box = await control.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44)
      }
    }
    async function checkLayout(width, columns) {
      await page.setViewportSize({ width, height: 800 })
      const tops = await rows.evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().top),
      )
      assert.equal(tops.filter((top) => top === tops[0]).length, columns)
      assert.ok(
        await rows.evaluateAll((items) =>
          items.every((item) => item.scrollWidth <= item.clientWidth + 1),
        ),
      )
    }
    await checkLayout(320, 1)
    await checkMobileControls()
    await checkLayout(390, 2)
    await checkLayout(1280, 2)
    const nav = page.getByRole('navigation', { name: 'Household' })
    await nav.getByRole('link', { name: 'Shopping list (3)' }).click()
    await page.waitForURL('**/shopping-list')
    await page.getByRole('button', { name: 'Bought Whole milk' }).waitFor()
    assert.equal(await grid.getAttribute('aria-pressed'), 'true')
    await checkLayout(320, 1)
    await checkMobileControls()
    await checkLayout(390, 2)
    await checkLayout(1280, 3)
    await search.fill('milk')
    const shopping = await rows.allTextContents()
    await list.press('Enter')
    assert.deepEqual(await rows.allTextContents(), shopping)
    await checkLayout(1280, 1)
    await nav.getByRole('link', { name: 'Inventory' }).click()
    await page.waitForURL('**/inventory')
    assert.equal(await list.getAttribute('aria-pressed'), 'true')
  },
)

test('a Member can dismiss and reopen the product dialog from inventory', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  await add(owner, houseId, 'Milk', 'Dairy & eggs', { p_opening_quantity: '2' })
  await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
  const addLink = page.getByRole('link', { name: 'Add product' })
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Product name')
  await addLink.press('Enter')
  await page.getByRole('dialog', { name: 'Add product' }).waitFor({ timeout: 3000 })
  await name.fill('Discard me')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await addLink.evaluate((el) => el === document.activeElement))
  await addLink.click()
  assert.equal(await name.inputValue(), '')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('Milk', { exact: true }).click()
  await page.getByRole('dialog', { name: 'Edit product' }).waitFor()
  assert.equal(await name.inputValue(), 'Milk')
  assert.equal(
    await dialog.getByLabel('Category').locator('option:checked').innerText(),
    'Dairy & eggs',
  )
  assert.equal(await dialog.getByLabel('On hand').inputValue(), '2')
  assert.ok(await dialog.getByLabel('Stock unit').isDisabled())
  await name.fill('Draft')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('link', { name: 'Edit Milk', exact: true }).click()
  assert.equal(await name.inputValue(), 'Milk')
})

test(
  'a Member can correct invalid input, add stock and edit the count with settings',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t)
    await page.goto(new URL('/inventory?add=1', app).href, { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Product name')
    const count = dialog.getByLabel('On hand')
    const save = dialog.getByRole('button', { name: 'Save product' })
    await name.fill('Rice')
    await dialog.getByLabel('Category').selectOption({ label: 'Pantry' })
    await count.fill('1.125')
    await save.click()
    await dialog.getByText(/whole number/).waitFor()
    assert.equal(await count.inputValue(), '1.125')
    assert.equal(await name.inputValue(), 'Rice')
    await dialog.getByLabel('Stock unit').selectOption('kg')
    await count.fill('1.125')
    await dialog.getByLabel('Set minimum and target').check()
    await dialog.getByLabel('Minimum', { exact: true }).fill('1')
    await dialog.getByLabel('Target', { exact: true }).fill('1')
    await save.click()
    await dialog.getByText(/greater than the minimum/).waitFor()
    await dialog.getByLabel('Target', { exact: true }).fill('3')
    await save.click()
    await page.getByText('1.125 kg', { exact: true }).waitFor()
    await page.getByRole('link', { name: 'Edit Rice' }).click()
    assert.equal(await dialog.getByLabel('Target', { exact: true }).inputValue(), '3')
    await name.fill('Brown rice')
    await count.fill('0.875')
    await save.click()
    await page.getByText('Brown rice', { exact: true }).waitFor()
    await page.getByText('0.875 kg', { exact: true }).waitFor({ timeout: 3000 })
    await page.getByRole('link', { name: 'Shopping list (1)' }).waitFor()
  },
)

test(
  'a concurrent restock keeps the draft for review and leaves settings unchanged',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Milk', 'Dairy & eggs', { p_opening_quantity: '2' })
    await page.goto(new URL('/inventory?edit=' + id, app).href, { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Product name')
    const count = dialog.getByLabel('On hand')
    await name.fill('Oat milk')
    await count.fill('5')
    await restock(owner, houseId, id, '1', 'each')
    await dialog.getByRole('button', { name: 'Save product' }).click()
    await dialog.getByText(/Nothing was saved/).waitFor()
    assert.equal(await name.inputValue(), 'Oat milk')
    assert.equal(await count.inputValue(), '5')
    await dialog.getByRole('button', { name: 'Review product' }).click()
    await page.waitForLoadState('networkidle')
    assert.equal(await name.inputValue(), 'Milk')
    assert.equal(await count.inputValue(), '3')
  },
)

test(
  'a saved product is visible even if its new name no longer matches the search',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Milk', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    await page.getByRole('searchbox').fill('milk')
    await page.getByRole('link', { name: 'Edit Milk' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Product name').fill('Cream')
    let destinationReads = 0
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (request.method() === 'GET' && url.pathname === '/inventory' && url.searchParams.has('saved')) {
        destinationReads++
      }
    })
    await dialog.getByRole('button', { name: 'Save product' }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(destinationReads, 0, 'the save response already contains the destination')
    await page.getByRole('link', { name: 'Edit Cream' }).waitFor({ timeout: 2000 })
    assert.match(page.url(), /\/inventory\?saved=(\d+)#product-\1$/)
    const saved = page.locator(new URL(page.url()).hash)
    await saved.getByText('Cream', { exact: true }).waitFor()
    assert.ok(await saved.evaluate((row) => row.getBoundingClientRect().top < innerHeight))
  },
)

test('a purchase keeps the shopping list scroll position', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  for (let i = 0; i < 15; i++) await add(owner, houseId, 'Item ' + i, 'Other')
  await page.goto(app + '/shopping-list', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Bought Item 14', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount bought (each)').fill('1')
  const before = await page.evaluate(() => scrollY)
  assert.ok(before > 0)
  await dialog.getByRole('button', { name: 'Confirm purchase' }).click()
  await page.waitForURL(app + '/shopping-list')
  await page.getByRole('link', { name: 'Shopping list (14)' }).waitFor()
  assert.equal(await page.evaluate(() => scrollY), before)
})

test('pantry views agree after adding, editing, consuming and undoing', chromeOnly, async (t) => {
  const { page } = await pantryBrowser(t)
  const link = (name) => page.getByRole('link', { name, exact: true })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')

  async function checkViews(name, quantity, activity) {
    await link('Edit ' + name).waitFor()
    await page.getByRole('main').getByText(quantity + ' each', { exact: true }).waitFor()
    await link(quantity ? 'Shopping list (0)' : 'Shopping list (1)').click()
    if (quantity) await page.getByText('All stocked up').waitFor()
    else await button('Bought ' + name).waitFor()
    await link('Activity').click()
    await link(activity).waitFor()
    await link('My Pantry').click()
    const summary = quantity ? '1 product · All stocked up' : '1 product · 1 needs restocking'
    await page.getByText(summary).waitFor()
    await link('Inventory').click()
    await link('Edit ' + name).waitFor()
  }

  await page.goto(app + '/inventory?add=1', { waitUntil: 'networkidle' })
  await dialog.getByLabel('Product name').fill('Milk')
  await dialog.getByLabel('Category').selectOption({ label: 'Dairy & eggs' })
  await button('Save product').click()
  await checkViews('Milk', 0, 'Added Milk')
  await link('Edit Milk').click()
  await dialog.getByLabel('Product name').fill('Cream')
  await dialog.getByLabel('On hand').fill('1')
  await button('Save product').click()
  await checkViews('Cream', 1, 'Renamed Milk to Cream')
  await button('Consume Cream').click()
  await checkViews('Cream', 0, 'Consumed Cream')
  await button('Undo').click()
  await checkViews('Cream', 1, 'Undid stock change for Cream')
})

test('Back shows fresh household views after a Count correction', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const rice = await add(owner, houseId, 'Rice', 'Pantry')
  await add(owner, houseId, 'Salt', 'Pantry')
  const link = (name) => page.getByRole('link', { name, exact: true })
  await page.goto(app, { waitUntil: 'networkidle' })
  await link('Shopping list (2)').click()
  await page.getByRole('button', { name: 'Bought Rice' }).waitFor()
  await link('Activity').click()
  await link('Added Salt').waitFor()
  await link('Inventory').click()
  await link('Manage stock for Salt').click()
  await page.getByLabel('Movement', { exact: true }).selectOption('correction')
  await page.locator('#stock-amount').fill('3')
  await restock(owner, houseId, rice, '2', 'each')
  await page.getByRole('button', { name: 'Save stock movement' }).click()
  await link('Shopping list (0)').waitFor()
  await page.getByText('2 each', { exact: true }).waitFor()
  await page.goBack()
  await page.getByText('3 each', { exact: true }).waitFor()
  await page.goBack()
  await link('Corrected count for Salt').waitFor()
  await link('Restocked Rice').waitFor()
  await page.goBack()
  await page.getByText('All stocked up').waitFor()
  await page.goBack()
  await page.getByText('2 products · All stocked up').waitFor()
})

test('retrying a lost edit response confirms the same correction', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const id = await add(owner, houseId, 'Milk', 'Dairy & eggs')
  await page.goto(new URL('/inventory?edit=' + id, app).href, { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('On hand').fill('3')
  await page.route(
    '**/inventory?edit=*',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  await dialog.getByRole('button', { name: 'Save product' }).click()
  await dialog.getByRole('button', { name: 'Retry save' }).click()
  await page.getByText('3 each', { exact: true }).waitFor()
  await dialog.waitFor({ state: 'hidden' })
})

test('direct edit links keep inventory present and exclude another household’s product', async () => {
  const owner = await person('Inventory Owner')
  const outsider = await person('Other Owner')
  const id = await add(owner, await household(owner), 'Private groceries', 'Other')
  await household(outsider)
  const path = '/inventory?edit=' + id
  const html = await owner.page(path)
  assert.ok(html.includes('Kitchen inventory'))
  assert.match(html, /<dialog[^>]*aria-labelledby="product-heading"/)
  const denied = await outsider.page(path)
  assert.ok(denied.includes('This product is unavailable.'))
  assert.ok(!denied.includes('Private groceries'))
  assert.ok(!denied.includes('<dialog'))
})

test(
  'a rename prompts review of an open correction without claiming the count changed',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Milk', 'Dairy & eggs', { p_opening_quantity: '2' })
    await page.goto(new URL('/inventory?stock=' + id, app).href, { waitUntil: 'networkidle' })
    await page.getByLabel('Movement', { exact: true }).selectOption('correction')
    await page.getByLabel('Counted amount').fill('4')
    const { category_id } = await checked(
      owner.supabase.from('products').select('category_id').eq('id', id).single(),
    )
    await checked(
      owner.supabase.rpc('save_product', {
        p_household_id: houseId,
        p_product_id: id,
        p_category_id: category_id,
        p_name: 'Whole milk',
        p_expected_unit: 'each',
        p_unit: 'each',
        p_replenish: false,
      }),
    )
    await page.getByRole('button', { name: 'Save stock movement' }).click()
    await page.getByRole('button', { name: 'Review current stock' }).waitFor()
    assert.match(
      await page.getByRole('alert').filter({ hasText: '2 each' }).innerText(),
      /product changed.*2 each/i,
    )
  },
)

test(
  'household revalidation preserves the opener and an archived product draft',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Milk', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const edit = page.getByRole('link', { name: 'Edit Milk' })
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Product name')
    async function refocus() {
      const checkedAccess = page.waitForResponse('**/household-access')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await checkedAccess
      await page.waitForLoadState('networkidle')
    }
    await edit.press('Enter')
    await name.fill('Draft')
    await refocus()
    assert.equal(await name.inputValue(), 'Draft')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await edit.evaluate((element) => element === document.activeElement))
    await edit.click()
    await name.fill('New draft')
    await checked(
      owner.supabase.rpc('change_product_archive', {
        p_household_id: houseId,
        p_product_id: id,
        p_operation: 'archive',
        p_expected_version: '0',
        p_expected_unit: 'each',
        p_request_id: randomUUID(),
      }),
    )
    await refocus()
    await dialog.getByText(/unavailable/).waitFor({ timeout: 2500 })
    assert.equal(await name.inputValue(), 'New draft')
    assert.ok(await dialog.getByRole('button', { name: 'Save product' }).isDisabled())
  },
)

test('the inventory illustration and category open the product editor', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  await add(owner, houseId, 'Milk', 'Dairy & eggs')
  await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
  const item = page.getByRole('listitem')
  const dialog = page.getByRole('dialog', { name: 'Edit product' })
  for (const target of [item.locator('img'), item.getByText('Dairy & eggs')]) {
    await target.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await target.boundingBox()
    await page.mouse.click(x + width / 2, y + height / 2)
    await dialog.waitFor({ timeout: 2500 })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Grid view' }).click()
  }
})

test(
  'one tap updates inventory status and shopping counts in list and grid',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Milk', 'Dairy & eggs', {
      p_unit: 'mL',
      p_opening_quantity: '12.5',
    })
    await page.goto(new URL('/inventory', app).href, {
      waitUntil: 'networkidle',
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const consume = button('Consume Milk')
    await consume.click()
    await button('Out of stock (1)').waitFor()
    await page.getByRole('link', { name: 'Shopping list (1)' }).waitFor()
    assert.ok(await consume.isDisabled())
    await button('Grid view').click()
    await button('Restock Milk').click()
    await page.getByText('50 mL', { exact: true }).waitFor()
    await button('In stock (1)').waitFor()
    await page.getByRole('link', { name: 'Shopping list (0)' }).waitFor()
  },
)

async function stockBalances(owner, id) {
  const history = await checked(
    owner.supabase
      .from('stock_history')
      .select('new_quantity::text')
      .eq('product_id', id)
      .order('id'),
  )
  return history.map((entry) => entry.new_quantity)
}

async function holdStockResponse(page) {
  const gate = Promise.withResolvers()
  await page.route(
    /\/(inventory|shopping-list)(\?.*)?$/,
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  return { release: gate.resolve }
}

test(
  'one tap retry after refresh keeps other products pending',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs')
    const milk = await add(owner, houseId, 'Milk', 'Dairy & eggs', { p_unit: 'mL' })
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const restock = page.getByRole('button', { name: 'Restock Eggs' })
    const lost = Promise.withResolvers()
    await page.route(
      '**/inventory',
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        await lost.promise
        await route.fetch()
        await route.abort()
      },
      { times: 1 },
    )
    try {
      await restock.click({ clickCount: 3 })
      await page.getByRole('button', { name: 'Restock Milk' }).click()
    } finally {
      lost.resolve()
    }
    await page.getByText('Unconfirmed', { exact: true }).waitFor()
    assert.equal(await page.getByRole('status', { name: 'Milk' }).innerText(), 'Pending 50 mL')
    assert.ok(await restock.isDisabled())
    await page.getByRole('button', { name: 'Refresh household' }).click()
    await page.getByText('1 each', { exact: true }).waitFor()
    const { release } = await holdStockResponse(page)
    try {
      await page.getByRole('button', { name: 'Retry change' }).click()
      assert.equal(await page.getByRole('status', { name: 'Eggs' }).innerText(), 'Checking stock…')
      assert.ok(await restock.isDisabled())
    } finally {
      release()
    }
    await page.getByText('3 each', { exact: true }).waitFor()
    await page.getByText('50 mL', { exact: true }).waitFor()
    await page.reload()
    await page.getByText('3 each', { exact: true }).waitFor()
    assert.deepEqual(await stockBalances(owner, id), ['1', '2', '3'])
    assert.deepEqual(await stockBalances(owner, milk), ['50'])
  },
)

test(
  'one tap retry after a lost response preserves every rapid restock exactly once',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const restock = page.getByRole('button', { name: 'Restock Eggs' })
    await page.route(
      '**/inventory',
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        await route.fetch()
        await route.abort()
      },
      { times: 1 },
    )
    await restock.click({ clickCount: 3 })
    await page.getByText('Unconfirmed', { exact: true }).waitFor()
    assert.ok(await restock.isDisabled())
    await page.getByRole('button', { name: 'Retry change' }).click()
    await page.getByText('3 each', { exact: true }).waitFor()
    await page.getByText('Eggs · 2 → 3 each').waitFor()
    assert.deepEqual(await stockBalances(owner, id), ['1', '2', '3'])
    await page.reload()
    await page.getByText('3 each', { exact: true }).waitFor()
  },
)

test('one tap rejection stays visible when the next queued tap succeeds', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const id = await add(owner, houseId, 'Milk', 'Dairy & eggs', { p_opening_quantity: '1' })
  await add(owner, houseId, 'Eggs', 'Dairy & eggs')
  await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
  await checked(
    owner.supabase.rpc('record_stock_movement', {
      p_household_id: houseId,
      p_product_id: id,
      p_expected_unit: 'each',
      p_movement_type: 'consume',
      p_amount: '1',
      p_request_id: randomUUID(),
    }),
  )
  const resume = Promise.withResolvers()
  let posts = 0
  await page.route('**/inventory', async (route) => {
    if (route.request().method() === 'POST' && ++posts === 2) await resume.promise
    await route.continue()
  })
  try {
    await page.evaluate(() => {
      document.querySelector('[aria-label="Consume Milk"]').click()
      document.querySelector('[aria-label="Restock Eggs"]').click()
    })
    await page.getByRole('alert').filter({ hasText: 'Already out of stock' }).waitFor({ timeout: 2000 })
    assert.ok(await page.getByRole('button', { name: 'Consume Milk' }).isDisabled())
    assert.equal(await page.getByRole('status', { name: 'Eggs' }).textContent(), 'Pending 1 each')
  } finally {
    resume.resolve()
  }
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Eggs' })
    .getByText('1 each', { exact: true })
    .waitFor()
  const alert = page.getByRole('alert').filter({ hasText: 'Milk' })
  await alert.filter({ hasText: 'Eggs stock updated' }).waitFor({ timeout: 3000 })
  assert.match(await alert.innerText(), /Already out of stock/)
  assert.match(await alert.innerText(), /Eggs stock updated/)
  assert.ok(await page.getByRole('button', { name: 'Consume Milk' }).isDisabled())
  assert.deepEqual(await stockBalances(owner, id), ['1', '0'])
})

test(
  'Bought opens from the product or button and preserves a filtered list after a partial purchase',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Milk', 'Dairy & eggs', {
      p_unit: 'L',
      p_replenish: true,
      p_minimum: '1',
      p_target: '3',
    })
    await page.goto(new URL('/shopping-list', app).href, { waitUntil: 'networkidle' })
    const search = page.getByRole('searchbox')
    await search.fill('mil')
    const dialog = page.getByRole('dialog', { name: 'Restock Milk' })
    const amount = dialog.getByLabel('Amount bought (L)')
    await page.getByRole('link', { name: 'Milk', exact: true }).click({ timeout: 3000 })
    await page.waitForURL('**/shopping-list?restock=' + id)
    assert.equal(await amount.inputValue(), '3')
    await amount.fill('2')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    const bought = page.getByRole('button', { name: 'Bought Milk' })
    await bought.click()
    assert.equal(await amount.inputValue(), '3')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await bought.click()
    await amount.fill('0.0001')
    const confirm = dialog.getByRole('button', { name: 'Confirm purchase' })
    const invalid = await holdStockResponse(page)
    try {
      await confirm.click()
      assert.equal(await dialog.getByRole('status').innerText(), 'Checking amount…')
    } finally {
      invalid.release()
    }
    await dialog.getByRole('alert').filter({ hasText: 'three decimal places' }).waitFor()
    await amount.fill('1')
    const { release } = await holdStockResponse(page)
    try {
      await confirm.click()
      await dialog.getByRole('status').filter({ hasText: 'Pending +1 L' }).waitFor({ timeout: 1000 })
      assert.ok(await dialog.getByText('In stock: 0 L').isVisible())
    } finally {
      release()
    }
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await search.inputValue(), 'mil')
    await page.getByText('1 L left · Suggested purchase: 2 L').waitFor()
    await page.getByRole('link', { name: 'Shopping list (1)' }).waitFor()
    await bought.click()
    assert.equal(await amount.inputValue(), '2')
    await amount.fill('4')
    await confirm.click()
    await page.getByText('All stocked up').waitFor()
    await page.getByRole('link', { name: 'Shopping list (0)' }).waitFor()
    await page.getByRole('link', { name: 'View inventory' }).click()
    await page.getByText('5 L', { exact: true }).waitFor()
  },
)

test(
  'Bought requires an explicit whole amount without a target and retries only the original purchase',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs')
    const direct = new URL('/shopping-list?restock=' + id, app).href
    await page.goto(direct, { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog', { name: 'Restock Eggs' })
    const amount = dialog.getByLabel('Amount bought (each)')
    const confirm = dialog.getByRole('button', { name: 'Confirm purchase' })
    assert.equal(await amount.inputValue(), '')
    await confirm.click()
    assert.ok(await amount.evaluate((input) => input.validity.valueMissing))
    for (const invalid of ['0', '1.5']) {
      await amount.fill(invalid)
      await confirm.click()
      await dialog.getByRole('alert').filter({ hasText: 'positive whole number' }).waitFor()
    }
    await amount.fill('3')
    await page.route(
      direct,
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        await Promise.all([route.fetch(), restock(owner, houseId, id, '2', 'each')])
        await route.abort()
      },
      { times: 1 },
    )
    await confirm.click({ clickCount: 2 })
    await dialog.getByRole('button', { name: 'Retry save' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText('All stocked up').waitFor()
    const entries = await checked(
      owner.supabase
        .from('stock_history')
        .select('old_quantity,new_quantity,movement_type,user_id')
        .eq('product_id', id)
        .order('id'),
    )
    assert.deepEqual(
      entries.map((row) => row.movement_type),
      ['restock', 'restock'],
    )
    assert.equal(entries[0].old_quantity, 0)
    assert.equal(entries[1].old_quantity, entries[0].new_quantity)
    assert.equal(entries[1].new_quantity, 5)
    const other = entries.find((row) => row.user_id === owner.id)
    assert.equal(other.new_quantity - other.old_quantity, 2)
    await page.goto(direct)
    await dialog.waitFor()
    assert.equal(await amount.inputValue(), '')
  },
)

test(
  'Activity shows household changes newest first and pages past newer purchases',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const link = page
      .getByRole('navigation', { name: 'Household' })
      .getByRole('link', { name: 'Activity' })
    await link.click({ timeout: 3000 })
    await page.getByText('No activity yet').waitFor()
    await page.getByText('Recent changes in Shopping tests').waitFor()
    assert.equal(await link.getAttribute('aria-current'), 'page')
    const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs')
    for (let i = 0; i < 25; i++) await restock(owner, houseId, id, '1', 'each')
    await page.reload({ waitUntil: 'networkidle' })
    const rows = page.getByRole('listitem')
    assert.equal(await rows.count(), 25)
    const first = await rows.first().innerText()
    assert.match(first, /Restocked Eggs/)
    assert.match(first, /24 → 25 each/)
    assert.match(first, /Filter Tester/)
    assert.match(first, /This session/)
    assert.ok(await rows.first().locator('time').getAttribute('datetime'))
    assert.match(await rows.last().innerText(), /0 → 1 each/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await restock(owner, houseId, id, '1', 'each')
    await page.getByRole('link', { name: 'Older changes' }).click()
    await rows.getByText('Added Eggs').waitFor()
    assert.equal(await rows.count(), 1)
    await page.getByRole('link', { name: 'Latest changes' }).click()
    await rows.first().getByText('25 → 26 each').waitFor()
    await checked(
      owner.supabase.from('products').update({ min_quantity: 3, target_quantity: 12 }).eq('id', id),
    )
    await page.reload({ waitUntil: 'networkidle' })
    assert.match(await rows.first().innerText(), /Target Unset → 12 each/)
    await rows.first().getByRole('link', { name: 'Edited Eggs' }).click()
    await page.getByRole('heading', { name: 'Stock history' }).waitFor()
    await link.click()
    await page.getByRole('link', { name: 'View inventory' }).click()
    await page.getByRole('heading', { name: 'Kitchen inventory' }).waitFor()
  },
)

test(
  'Undo survives a lost response and dismissal retires the newest purchase',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs', { p_opening_quantity: '1' })
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const undo = button('Undo')
    await button('Consume Eggs').click()
    await undo.waitFor({ timeout: 3000 })
    await page.getByText('Eggs · 1 → 0 each').waitFor()
    await page.getByRole('link', { name: 'Shopping list (1)' }).waitFor()
    await page.route(
      '**/inventory',
      async (route) => {
        if (route.request().method() !== 'POST') return route.continue()
        await route.fetch()
        await route.abort()
      },
      { times: 1 },
    )
    await undo.click()
    await button('Retry Undo').click()
    await page.getByText('Undid change to Eggs.').waitFor()
    await page.getByRole('link', { name: 'Shopping list (0)' }).waitFor()
    assert.equal(await undo.count(), 0)
    await button('Consume Eggs').click()
    await page.getByRole('link', { name: 'Shopping list (1)' }).click()
    await button('Bought Eggs').click()
    await page.getByLabel('Amount bought (each)').fill('6')
    await button('Confirm purchase').click()
    await page.getByText('All stocked up').waitFor()
    await page.getByText('Eggs · 0 → 6 each').waitFor()
    await undo.click()
    await button('Bought Eggs').waitFor()
    await button('Dismiss').click()
    await button('Dismiss').waitFor({ state: 'hidden' })
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await button('Dismiss').count(), 0)
    const events = await checked(
      owner.supabase.from('stock_history').select('movement_type').eq('product_id', id).order('id'),
    )
    assert.deepEqual(
      events.map((event) => event.movement_type),
      ['opening', 'consume', 'undo', 'consume', 'restock', 'undo'],
    )
  },
)

test(
  'Undo announces adds and edits, then refreshes a stale change without reverting the Owner’s rename',
  chromeOnly,
  async (t) => {
    const { page, owner } = await pantryBrowser(t)
    await page.goto(new URL('/inventory?add=1', app).href, { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Product name')
    const save = dialog.getByRole('button', { name: 'Save product' })
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await name.fill('Milk')
    await dialog.getByLabel('Category').selectOption({ label: 'Dairy & eggs' })
    await dialog.getByLabel('On hand').fill('2')
    await save.click()
    await page.getByText('Added Milk · 2 each').waitFor()
    await page.getByRole('link', { name: 'Edit Milk' }).click()
    await name.fill('Oat milk')
    await dialog.getByLabel('On hand').fill('0')
    await save.click()
    await page.getByText('Updated Oat milk · 2 → 0 each').waitFor()
    await undo.click()
    await page.getByRole('link', { name: 'Edit Milk' }).waitFor()
    await page.getByRole('link', { name: 'Shopping list (0)' }).waitFor()
    await page.getByRole('button', { name: 'Consume Milk' }).click()
    await page.getByText('Milk · 2 → 1 each').waitFor()
    await checked(owner.supabase.from('products').update({ name: 'Skim milk' }).eq('name', 'Milk'))
    await undo.click()
    await page.getByText(/changed again/).waitFor()
    await page.getByRole('button', { name: 'Consume Skim milk' }).waitFor()
    await page.getByText('1 each', { exact: true }).waitFor()
    assert.equal(await undo.count(), 0)
    await page.getByRole('button', { name: 'Restock Skim milk' }).click()
    await undo.waitFor()
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await undo.waitFor({ state: 'hidden' })
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await undo.count(), 0)
  },
)

test(
  'Undo distinguishes untouched edits and settings changes from the previous action',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Milk', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const edit = page.getByRole('link', { name: 'Edit Milk' })
    const dialog = page.getByRole('dialog')
    const save = dialog.getByRole('button', { name: 'Save product' })
    await page.getByRole('button', { name: 'Restock Milk' }).click()
    await page.getByText('Milk · 0 → 1 each').waitFor()
    await edit.click()
    await save.click()
    await page.getByText('No changes to Milk.').waitFor({ timeout: 2500 })
    assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).count(), 0)
    await edit.click()
    await dialog.getByLabel('Set minimum and target').check()
    await dialog.getByLabel('Minimum', { exact: true }).fill('1')
    await dialog.getByLabel('Target', { exact: true }).fill('3')
    await save.click()
    await page.getByText('Milk · Minimum 1 each · Target 3 each').waitFor()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await page.getByRole('link', { name: 'Shopping list (0)' }).waitFor()
  },
)

test(
  'Undo unavailable after dismissal elsewhere does not hide a later success',
  chromeOnly,
  async (t) => {
    const { page, owner, member, houseId } = await pantryBrowser(t)
    await add(owner, houseId, 'Milk', 'Dairy & eggs')
    await page.goto(new URL('/inventory', app).href, { waitUntil: 'networkidle' })
    const restock = page.getByRole('button', { name: 'Restock Milk' })
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    await restock.click()
    await undo.waitFor()
    const action = await checked(
      member.supabase.rpc('latest_pantry_action', { p_household_id: houseId }).single(),
    )
    await checked(
      member.supabase.rpc('dismiss_pantry_action', {
        p_household_id: houseId,
        p_token: action.token,
      }),
    )
    await undo.click()
    await page.getByText(/no longer available for your sign-in/).waitFor()
    await restock.click()
    await page.getByText('Milk · 1 → 2 each').waitFor()
    await undo.waitFor()
  },
)

test(
  'household dialog shows a Member the roster and unavailable reminders',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t)
    await page.goto(app + '/inventory')
    const trigger = page.getByRole('button', {
      name: 'Household settings, Shopping tests',
    })
    await trigger.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Household' })
    await dialog.getByText('Pantry Member (you) · Member').waitFor()
    await dialog.getByText('Filter Tester · Owner').waitFor()
    assert.equal(await dialog.getByRole('textbox').count(), 0)
    await dialog.getByText(/owner needs to confirm the time zone/i).waitFor()
    assert.ok(await dialog.getByRole('button', { name: 'Turn on email reminders' }).isDisabled())
    assert.equal(await dialog.getByRole('link', { name: /dashboard/i }).getAttribute('href'), '/')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate((button) => button === document.activeElement))
  },
)

async function changeMembership(actor, member, change) {
  const { id } = await checked(
    member.supabase.from('members').select('id').eq('user_id', member.id).single(),
  )
  const result = await checked(
    actor.supabase.rpc('change_household_membership', {
      p_membership_id: id,
      p_change: change,
    }),
  )
  assert.equal(result, 'changed')
}

test(
  'household dialog discards drafts and only saves while still an Owner',
  chromeOnly,
  async (t) => {
    const { page, owner, member } = await pantryBrowser(t)
    await changeMembership(owner, member, 'promote')
    await page.goto(app + '/activity')
    const trigger = page.getByRole('button', { name: /Household settings/ })
    await trigger.click()
    const dialog = page.getByRole('dialog')
    const name = dialog.getByLabel('Household name')
    const save = dialog.getByRole('button', { name: 'Save household name' })
    await name.fill('Draft')
    await dialog.getByRole('button', { name: 'Close' }).click()
    await trigger.click()
    assert.equal(await name.inputValue(), 'Shopping tests')
    await name.fill('   ')
    await save.click()
    await dialog.getByText(/between 1 and 100/).waitFor()
    await name.fill('New pantry')
    await save.click()
    await trigger.getByText('New pantry').waitFor()
    await changeMembership(member, member, 'step_down')
    await name.fill('Blocked')
    await save.click()
    await dialog.getByText(/Unable to rename/).waitFor()
    await page.reload()
    await trigger.click()
    await dialog.getByText('New pantry').waitFor()
    assert.equal(await name.count(), 0)
  },
)

test(
  'household dialog links to owner setup and saves personal reminder consent',
  chromeOnly,
  async (t) => {
    const { page, owner, member } = await pantryBrowser(t)
    await changeMembership(owner, member, 'promote')
    const open = () => page.getByRole('button', { name: /Household settings/ }).click()
    await page.goto(app + '/shopping-list')
    await open()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('link', { name: 'Set household time zone' }).click()
    await page.getByLabel('Household time zone').fill('Europe/Rome')
    await page.getByRole('button', { name: 'Confirm time zone' }).click()
    await page.getByRole('button', { name: 'Save time zone' }).waitFor()
    await page.goto(app + '/shopping-list')
    await open()
    await dialog.getByText(/6 p.m. in Europe\/Rome/).waitFor()
    await dialog.getByRole('button', { name: 'Turn on email reminders' }).click()
    await dialog.getByText('Reminders are on.').waitFor()
    await page.reload()
    await open()
    await dialog.getByRole('button', { name: 'Turn off email reminders' }).click()
    await dialog.getByText('Reminders are off.').waitFor()
    await page.goto(app + '/')
    await page.getByRole('switch', { checked: false }).click()
    await page.getByRole('switch', { checked: true }).waitFor()
    await open()
    await dialog.getByRole('button', { name: 'Turn off email reminders' }).click()
    await dialog.getByText('Reminders are off.').waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('switch', { checked: false }).waitFor()
    assert.equal(await page.getByText('Email reminders turned on.').count(), 0)
  },
)

test('pantry controls fit narrow and wide screens with enlarged text', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const id = await add(owner, houseId, 'Eggs' + 'x'.repeat(60), 'Dairy & eggs')
  for (const path of [
    '/inventory',
    '/shopping-list',
    '/activity',
    '/inventory?add=1',
    '/inventory?edit=' + id,
    '/shopping-list?restock=' + id,
  ]) {
    await page.goto(app + path, { waitUntil: 'networkidle' })
    const modal = path.includes('?')
    if (modal) await page.getByRole('dialog').waitFor()
    for (const view of modal || path === '/activity' ? [null] : ['List view', 'Grid view']) {
      if (view) await page.getByRole('button', { name: view }).click()
      for (const width of [320, 390, 768, 1366]) {
        await page.setViewportSize({ width, height: 800 })
        for (const size of ['100%', '200%']) {
          const overflow = await page.evaluate((size) => {
            document.documentElement.style.fontSize = size
            return Array.from(document.querySelectorAll('html,main,li,button,a,dialog[open]'))
              .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
              .map((node) => node.tagName + ' ' + node.innerText.slice(0, 30))
          }, size)
          assert.deepEqual(overflow, [], [path, view, width, size].join(' '))
        }
      }
    }
  }
})

test('two pantry sessions recheck stock and access on reconnect', chromeOnly, async (t) => {
  const { page, owner, member } = await pantryBrowser(t)
  const second = await page.context().browser().newPage()
  second.setDefaultTimeout(10000)
  await signInBrowser(second, owner)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const link = (name) => page.getByRole('link', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const offline = async (browserPage) => {
    await browserPage.context().setOffline(true)
    await browserPage.getByText(/offline. Reconnect/).waitFor()
    assert.equal(await browserPage.getByRole('main').count(), 0)
    assert.equal(await browserPage.getByRole('banner').count(), 0)
  }
  await second.goto(app + '/shopping-list', { waitUntil: 'networkidle' })
  await second.getByText('All stocked up').waitFor()
  await offline(second)
  await page.goto(app + '/inventory', { waitUntil: 'networkidle' })
  await page.getByText('Your inventory is empty.').waitFor()
  const opener = link('Add product')
  await opener.press('Enter')
  await dialog.getByLabel('Product name').fill('Eggs')
  await dialog.getByLabel('Category').selectOption({ label: 'Dairy & eggs' })
  await dialog.getByLabel('On hand').fill('1')
  await button('Save product').click()
  const notice = page.locator('[aria-live="polite"]').getByText('Added Eggs · 1 each')
  await notice.waitFor()
  await button('Consume Eggs').click()
  await link('Shopping list (1)').click()
  await second.context().setOffline(false)
  await second.getByRole('button', { name: 'Bought Eggs' }).waitFor()
  const bought = button('Bought Eggs')
  await bought.press('Enter')
  await dialog.getByLabel('Amount bought (each)').fill('6')
  await button('Confirm purchase').click()
  await page.getByText('All stocked up').waitFor()
  await link('Shopping list (0)').waitFor()
  await second.getByRole('button', { name: 'Refresh household' }).click()
  await second.getByText('All stocked up').waitFor()
  await button('Undo').click()
  await bought.waitFor()
  await link('Shopping list (1)').waitFor()
  await link('Activity').click()
  await link('Undid stock change for Eggs').click()
  await page.getByRole('heading', { name: 'Stock history' }).waitFor()
  await button('Archive product').click()
  await link('View archived product Eggs').click()
  await page.getByText(/Stock when archived: 0 each/).waitFor()
  await link('Shopping list (0)').click()
  await page.getByText('All stocked up').waitFor()

  await offline(page)
  await changeMembership(owner, member, 'remove')
  await page.context().setOffline(false)
  await page.getByRole('heading', { name: 'Create a household' }).waitFor()
  await offline(second)
  assert.ifError((await owner.supabase.auth.signOut({ scope: 'local' })).error)
  await second.context().setOffline(false)
  await second.waitForURL(/\/login/)
})

test(
  'keyboard users can review a pantry draft and wait for confirmation',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t)
    await page.goto(app + '/inventory', { waitUntil: 'networkidle' })
    const opener = page.getByRole('link', { name: 'Add product' })
    await opener.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Add product' })
    const name = dialog.getByLabel('Product name')
    await name.waitFor()
    assert.ok(
      await name.evaluate(
        (input) =>
          input.matches(':focus-visible') && getComputedStyle(input).outlineStyle !== 'none',
      ),
    )
    // Native dialogs allow Tab to reach browser chrome, but never background controls.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      assert.ok(
        await dialog.evaluate((el) => !document.hasFocus() || el.contains(document.activeElement)),
        await page.evaluate(() => document.activeElement.tagName),
      )
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await opener.evaluate((el) => el === document.activeElement))
    await opener.press('Enter')
    await name.fill('Milk')
    await dialog.getByLabel('Category').selectOption({ label: 'Dairy & eggs' })
    const save = dialog.getByRole('button', { name: 'Save product' })
    const { promise, resolve } = Promise.withResolvers()
    await page.route('**/inventory?add=1', async (route) => {
      if (route.request().method() === 'POST') await promise
      await route.continue()
    })
    try {
      await save.press('Enter')
      const pending = dialog.getByRole('button', { name: 'Saving…' })
      await pending.waitFor()
      assert.ok(await pending.isDisabled())
      await page.keyboard.press('Escape')
      assert.ok(await dialog.isVisible())
    } finally {
      resolve()
    }
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText(/Added Milk/).waitFor()
  },
)

test('expired sign-in cookies keep a private dialog hidden on reconnect', chromeOnly, async (t) => {
  const { page } = await pantryBrowser(t)
  await page.goto(app + '/inventory?add=1', { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Product name').fill('Apples')
  const context = page.context()
  await context.setOffline(true)
  await page.getByText(/offline. Reconnect/).waitFor()
  assert.equal(await dialog.count(), 0)
  const cookies = (await context.cookies(app)).filter(({ name }) => name.startsWith('sb-'))
  assert.ok(cookies.length > 0)
  await context.addCookies(cookies.map((cookie) => ({ ...cookie, expires: 1 })))
  await context.setOffline(false)
  await page.waitForURL(/\/login/)
  assert.equal(await dialog.count(), 0)
})

test(
  'dashboard overview prioritizes out-of-stock products and opens Restock without buying',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    for (const name of ['Apple', 'Bread', 'Cheddar', 'Dates', 'Eggs']) {
      await add(owner, houseId, name, 'Other', {
        p_opening_quantity: '1',
        p_replenish: true,
        p_minimum: '1',
        p_target: '3',
      })
    }
    const id = await add(owner, houseId, 'Whole milk', 'Dairy & eggs', { p_unit: 'L' })
    await add(owner, houseId, 'Rice', 'Other', { p_opening_quantity: '4' })
    await page.goto(app, { waitUntil: 'networkidle' })
    const preview = page.getByRole('region', { name: 'Needs restocking' })
    assert.equal(await preview.getByRole('listitem').count(), 5)
    await page.getByText('7 products · 6 need restocking').waitFor()
    await page.getByRole('link', { name: 'Shopping list (6)' }).waitFor()
    const first = preview.getByRole('listitem').first()
    assert.match(await first.innerText(), /Whole milk[\s\S]*0 L on hand[\s\S]*Out of stock/)
    await first.getByRole('link').press('Enter')
    await page.waitForURL('**/shopping-list?restock=' + id)
    await page.getByRole('dialog', { name: 'Restock Whole milk' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Bought Whole milk' }).waitFor()
  },
)

test(
  'dashboard overview shows the household, personal reminders and three latest changes',
  chromeOnly,
  async (t) => {
    const { page, owner, member, houseId } = await pantryBrowser(t)
    await page.goto(app, { waitUntil: 'networkidle' })
    const activity = page.getByRole('region', { name: 'Recent activity' })
    assert.equal(await activity.count(), 1)
    await activity.getByText('No activity yet').waitFor()
    await page.getByText('Your inventory is empty.').waitFor()
    const toggle = page.getByRole('switch', { name: 'Email reminders' })
    assert.ok(await toggle.isDisabled())
    const { id } = await checked(
      owner.supabase.from('members').select('id').eq('user_id', owner.id).single(),
    )
    await checked(
      owner.supabase.rpc('set_reminder_time_zone', {
        p_membership_id: id,
        p_time_zone: 'Europe/Rome',
      }),
    )
    for (const product of ['Rice', 'Coffee', 'Eggs', 'Milk']) {
      await add(product === 'Milk' ? member : owner, houseId, product, 'Other', {
        p_opening_quantity: '2',
      })
    }
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByText('All stocked up', { exact: true }).waitFor()
    await page.getByText('2 members').waitFor()
    await page.getByText('6 p.m. · Europe/Rome').waitFor()
    const events = activity.getByRole('listitem')
    assert.equal(await events.count(), 3)
    assert.match(await events.first().innerText(), /Pantry Member.*Milk/)
    assert.equal(await activity.getByText(/Rice/).count(), 0)
    await toggle.press('Space')
    await page.getByRole('switch', { checked: true }).waitFor()
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await activity.getByRole('link', { name: 'View all' }).click()
    await page.waitForURL('**/activity')
  },
)

test('dashboard overview reflows long names without clipping controls', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const longName = 'Household' + 'x'.repeat(65)
  await checked(owner.supabase.from('households').update({ name: longName }).eq('id', houseId))
  await add(owner, houseId, 'Coffee' + 'x'.repeat(65), 'Other')
  await page.goto(app, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: longName }).waitFor()
  const stock = page.getByRole('region', { name: 'Needs restocking' })
  const household = page.getByRole('region', { name: 'Household', exact: true })
  for (const width of [320, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 850 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    const left = await stock.boundingBox()
    const right = await household.boundingBox()
    if (width < 768) assert.ok(right.y >= left.y + left.height)
    else assert.ok(right.x >= left.x + left.width)
    assert.ok(
      await page
        .locator('main a, main button')
        .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth + 1)),
    )
  }
})

function managementDialog(page) {
  const dialog = page.getByRole('dialog')
  return { dialog, button: (name) => dialog.getByRole('button', { name, exact: true }) }
}

test(
  'dashboard Manage returns to each menu item and closes to the original trigger',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t)
    await page.goto(app, { waitUntil: 'networkidle' })
    const manage = page.getByRole('button', { name: 'Manage', exact: true })
    assert.equal(await manage.count(), 1)
    await manage.press('Enter')
    const { dialog, button } = managementDialog(page)
    const back = button('Back to Manage household')
    assert.equal(await back.count(), 0)
    for (const section of ['Members', 'Reminders', 'Household name', 'Account']) {
      const item = button(section)
      await item.press('Enter')
      await page.getByRole('dialog', { name: section, exact: true }).waitFor()
      assert.ok(
        await dialog.evaluate(
          (el) =>
            el.contains(document.activeElement) &&
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll('button:not([hidden] *)')].every(
              (button) => button.offsetHeight >= 44 && button.offsetWidth >= 44,
            ),
        ),
      )
      if (section === 'Members') {
        await button('Leave household').waitFor()
        assert.equal(await button('Create invitation').count(), 0)
      } else if (section === 'Reminders') {
        assert.ok(await button('Turn on email reminders').isDisabled())
        assert.equal(await dialog.getByRole('textbox').count(), 0)
      } else if (section === 'Household name') {
        await dialog.getByText('Shopping tests').waitFor()
        assert.equal(await dialog.getByRole('textbox').count(), 0)
      } else {
        await dialog.getByText(/@example.com/).waitFor()
        await button('Logout').waitFor()
      }
      await back.press('Enter')
      await item.waitFor()
      assert.ok(await item.evaluate((el) => el === document.activeElement))
    }
    await button('Account').click()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await manage.evaluate((el) => el === document.activeElement))
    const summary = page.getByRole('button', { name: '2 members' })
    await summary.click()
    await page.getByRole('dialog', { name: 'Members' }).waitFor()
    assert.equal(await back.count(), 0)
    await button('Close').click()
    assert.ok(await summary.evaluate((el) => el === document.activeElement))
  },
)

test(
  'dashboard owner can cancel removal, manage invitations and confirm removal',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t, true)
    await page.goto(app, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    const { dialog, button } = managementDialog(page)
    await button('Members').click()
    await dialog.getByText(/Promote another member/).waitFor()
    assert.equal(await button('Leave household').count(), 0)
    await button('Remove').click()
    await button('Back to Members').press('Enter')
    assert.ok(await button('Remove').evaluate((el) => el === document.activeElement))
    await button('Create invitation').click()
    await dialog.getByRole('link', { name: 'Invitation link' }).waitFor()
    await button('Revoke').click()
    await button('Revoke').waitFor({ state: 'hidden' })
    await button('Remove').click()
    await dialog.getByText(/Remove Pantry Member/).waitFor()
    await button('Confirm removal').click()
    await button('Create invitation').waitFor()
    await button('Remove').waitFor({ state: 'hidden' })
    await button('Close').click()
    await page.getByRole('button', { name: '1 member' }).waitFor()
  },
)

test(
  'dashboard owner saves refresh the overview and header and Back discards a failed draft',
  chromeOnly,
  async (t) => {
    const { page } = await pantryBrowser(t, true)
    await page.goto(app, { waitUntil: 'networkidle' })
    const { dialog, button } = managementDialog(page)
    const header = page.getByRole('button', { name: /Household settings,/ })
    await header.click()
    await dialog.getByRole('link', { name: 'Set household time zone' }).click()
    await dialog.getByLabel('Household time zone').waitFor()
    await button('Close').click()
    assert.ok(await header.evaluate((el) => document.activeElement === el))
    await page.getByRole('link', { name: 'Confirm household time zone' }).click()
    await dialog.getByLabel('Household time zone').fill('Europe/Rome')
    await button('Confirm time zone').click()
    await button('Save time zone').waitFor()
    await button('Close').click()
    await page.getByText('6 p.m. · Europe/Rome').waitFor()
    assert.ok(
      await page
        .getByRole('button', { name: 'Manage', exact: true })
        .evaluate((el) => document.activeElement === el),
    )
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    await button('Household name').click()
    const name = dialog.getByLabel('Household name', { exact: true })
    await name.fill('   ')
    await button('Save household name').click()
    await dialog.getByRole('alert').waitFor()
    await button('Back to Manage household').click()
    await button('Household name').click()
    assert.equal(await name.inputValue(), 'Shopping tests')
    await name.fill('New pantry')
    await button('Save household name').click()
    await dialog.getByText('Household name updated.').waitFor()
    await button('Close').click()
    await page.getByRole('heading', { name: 'New pantry' }).waitFor()
    assert.equal(await header.getAttribute('aria-label'), 'Household settings, New pantry')
  },
)

test(
  'dashboard Members handles a promotion and a change of access during rename',
  chromeOnly,
  async (t) => {
    const { page, owner } = await pantryBrowser(t, true)
    await page.goto(app, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    const { dialog, button } = managementDialog(page)
    await button('Members').click()
    await button('Promote to owner').click()
    await button('Step down').waitFor()
    await button('Back to Manage household').click()
    await button('Household name').click()
    await dialog.getByLabel('Household name', { exact: true }).fill('Blocked')
    await changeMembership(owner, owner, 'step_down')
    await button('Save household name').click()
    await dialog.getByText(/Check that you are an owner/).waitFor()
    await button('Close').click()
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '2 members' }).click()
    await button('Leave household').waitFor()
    assert.equal(await button('Create invitation').count(), 0)
  },
)

test('dashboard keeps pending invitations and blocks stale removal', chromeOnly, async (t) => {
  const { page, owner, member } = await pantryBrowser(t, true)
  await page.goto(app, { waitUntil: 'networkidle' })
  const { dialog, button } = managementDialog(page)
  const summary = page.getByRole('button', { name: '2 members' })
  await summary.click()
  const { promise, resolve } = Promise.withResolvers()
  await page.route(
    app + '/',
    async (route) => {
      await promise
      await route.continue()
    },
    { times: 1 },
  )
  await button('Create invitation').click()
  await button('Creating invitation…').waitFor()
  await button('Close').click()
  await summary.click()
  try {
    assert.equal(await button('Create invitation').count(), 0)
  } finally {
    resolve()
  }
  await dialog.getByRole('link', { name: 'Invitation link' }).waitFor()
  await button('Remove').click()
  await changeMembership(owner, member, 'promote')
  await button('Confirm removal').click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await button('Confirm removal').count(), 0)
  await button('Back to Members').click()
  await button('Step down').waitFor()
})

for (const path of ['/inventory', '/shopping-list']) {
  test(
    path + ' shows pending stock on each affected row before the next paint',
    chromeOnly,
    async (t) => {
      const { page, owner, houseId } = await pantryBrowser(t)
      const milk = await add(owner, houseId, 'Milk', 'Dairy & eggs', {
        p_unit: 'mL',
        p_opening_quantity: '12.125',
        p_replenish: true,
        p_minimum: '500',
        p_target: '1000',
      })
      const eggs = await add(owner, houseId, 'Eggs', 'Dairy & eggs', {
        p_replenish: true,
        p_minimum: '10',
        p_target: '20',
      })
      await page.goto(new URL(path, app).href, { waitUntil: 'networkidle' })
      const hold = Promise.withResolvers()
      const second = Promise.withResolvers()
      const resume = Promise.withResolvers()
      let posts = 0
      await page.route('**' + path, async (route) => {
        if (route.request().method() === 'POST') {
          posts++
          if (posts === 1) await hold.promise
          if (posts === 2) {
            second.resolve()
            await resume.promise
          }
        }
        await route.continue()
      })
      const row = (name) =>
        page
          .getByRole('listitem')
          .filter({ has: page.getByRole('button', { name: 'Restock ' + name, exact: true }) })
      try {
        const frames = await page.evaluate(async () => {
          const frames = []
          for (const label of [
            'Consume Milk',
            'Restock Milk',
            'Restock Eggs',
            'Consume Eggs',
            'Restock Eggs',
            'Restock Eggs',
            'Restock Eggs',
          ]) {
            const button = document.querySelector('[aria-label="' + label + '"]')
            if (!button) throw Error('Missing ' + label)
            button.click()
            await new Promise((resolve) => requestAnimationFrame(resolve))
            const status = button.closest('li').querySelector('[role=status]')
            frames.push(status?.checkVisibility() && status.textContent)
          }
          return frames
        })
        assert.deepEqual(frames, [
          'Pending 0 mL',
          'Pending 50 mL',
          'Pending 1 each',
          'Pending 0 each',
          'Pending 1 each',
          'Pending 2 each',
          'Pending 3 each',
        ])
        assert.match(await row('Milk').innerText(), /12\.125 mL/)
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        )
        await restock(owner, houseId, milk, '100', 'mL')
        hold.resolve()
        await Promise.race([
          second.promise,
          page.waitForTimeout(5000).then(() => {
            throw Error('Second request stalled')
          }),
        ])
        await row('Milk')
          .getByText('Pending 112.125 mL', { exact: true })
          .waitFor({ timeout: 2000 })
        assert.match(await row('Milk').innerText(), /62\.125 mL/)
        assert.equal(await row('Eggs').getByRole('status').textContent(), 'Pending 3 each')
      } finally {
        hold.resolve()
        resume.resolve()
      }
      await row('Milk')
        .getByText(/112\.125 mL/)
        .first()
        .waitFor()
      await row('Eggs')
        .getByText(/^3 each/)
        .first()
        .waitFor()
      assert.deepEqual(await stockBalances(owner, milk), ['12.125', '112.125', '62.125', '112.125'])
      assert.deepEqual(await stockBalances(owner, eggs), ['1', '0', '1', '2', '3'])
    },
  )
}

test('one tap can be retried after a refresh empties Shopping list', chromeOnly, async (t) => {
  const { page, owner, houseId } = await pantryBrowser(t)
  const id = await add(owner, houseId, 'Eggs', 'Dairy & eggs')
  await page.goto(new URL('/shopping-list', app).href, { waitUntil: 'networkidle' })
  await page.route(
    '**/shopping-list',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  await page.getByRole('button', { name: 'Restock Eggs' }).click({ clickCount: 2 })
  const retry = page.getByRole('button', { name: 'Retry change' })
  await retry.waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText('All stocked up').waitFor()
  await retry.click({ timeout: 2000 })
  await retry.waitFor({ state: 'hidden' })
  await page.getByText('Eggs · 1 → 2 each').waitFor()
  assert.deepEqual(await stockBalances(owner, id), ['1', '2'])
})

test(
  'prefetched links read another member’s changes and keep private pages out of offline storage',
  chromeOnly,
  async (t) => {
    const { page, owner, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Saffron', 'Pantry')
    const finished = []
    function record(request) {
      if (request.headers()['next-router-prefetch']) finished.push(request.response())
    }
    page.on('requestfinished', record)
    await page.goto(app, { waitUntil: 'networkidle' })
    await page.getByText('1 product · 1 needs restocking').waitFor()
    page.off('requestfinished', record)
    const prefetched = (await Promise.all(finished))
      .filter((response) => response?.ok())
      .map((response) => routeName(response.url()))
    for (const path of ['/inventory', '/shopping-list', '/activity']) assert(prefetched.includes(path))
    await restock(owner, houseId, id, '2', 'each')
    const link = (name) => page.getByRole('link', { name, exact: true })
    await link('Inventory').press('Enter')
    await page.getByText('2 each', { exact: true }).waitFor()
    await link('Shopping list (0)').click()
    await page.getByText('All stocked up').waitFor()
    await link('Activity').click()
    await link('Restocked Saffron').waitFor()
    const offline = await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      const requests = []
      for (const key of await caches.keys())
        requests.push(...(await (await caches.open(key)).keys()))
      return {
        publicOnly: requests.every((request) => {
          const url = new URL(request.url)
          return (
            url.origin === location.origin &&
            !url.search &&
            ['/pwa/offline.html', '/pwa/icon-192.png', '/pwa/icon-512.png'].includes(url.pathname)
          )
        }),
        entries: requests.length,
        databases: (await indexedDB.databases()).length,
        local: localStorage.length,
      }
    })
    assert.deepEqual(offline, { publicOnly: true, entries: 3, databases: 0, local: 0 })
  },
)

test(
  'switching to another authorized account rejects the original draft until explicit retry',
  chromeOnly,
  async (t) => {
    const { page, owner, member, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Draft rice', 'Pantry')
    const state = async () => {
      const product = await checked(
        owner.supabase.from('products').select('quantity::text').eq('id', id).single(),
      )
      const history = await checked(
        owner.supabase.from('stock_history').select('user_id').eq('product_id', id),
      )
      return { quantity: product.quantity, history }
    }
    await page.goto(app + '/inventory?edit=' + id, { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('On hand').fill('3')
    await signInBrowser(page, owner)
    await dialog.getByRole('button', { name: 'Save product' }).click()
    await dialog.getByText(/Sign in with the account/).waitFor()
    assert.deepEqual(await state(), { quantity: '0', history: [] })
    await signInBrowser(page, member)
    await dialog.getByRole('button', { name: 'Retry save' }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await state(), { quantity: '3', history: [{ user_id: member.id }] })
  },
)

test('verified setup, join, downgrade and removal enforce current access without the UI', async () => {
  const owner = await confirmedSession({ url, key, adminKey }, 'Owner')
  const guest = await confirmedSession({ url, key, adminKey }, 'Guest')
  const db = guest.supabase
  const get = (path) => fetch(app + path, { headers: { cookie: guest.cookie() } })
  async function access(expected) {
    const res = await get('/household-access')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('cache-control'), /no-store/)
    const body = await res.json()
    assert.equal(body.status, 'verified')
    assert.equal(body.hasMembership, expected)
    return body.scope
  }
  const initial = await access(false)
  const setup = await (await get('/')).text()
  assert.ok(setup.includes('Create a household') && setup.includes('Join a household'))
  const house = await household(owner)
  const id = await add(owner, house, 'Private lentils', 'Pantry')
  await joinHousehold(owner, guest)
  assert.ok((await access(true)) !== initial)
  assert.ok((await (await get('/inventory')).text()).includes('Private lentils'))
  const membership = async (user) =>
    (await checked(user.supabase.from('members').select('id').eq('user_id', user.id).single())).id
  const guestMembershipId = await membership(guest)
  const ownerMembershipId = await membership(owner)
  await changeMembership(owner, guest, 'promote')
  const zone = (tz) =>
    checked(
      db.rpc('set_reminder_time_zone', { p_membership_id: guestMembershipId, p_time_zone: tz }),
    )
  assert.equal(await zone('Europe/Rome'), 'saved')
  const [invitation] = await checked(db.rpc('create_household_invitation'))
  await changeMembership(guest, guest, 'step_down')
  assert.equal(await zone('UTC'), 'not_allowed')
  assert.equal(
    await checked(
      db.rpc('set_reminder_consent', { p_membership_id: ownerMembershipId, p_enabled: true }),
    ),
    'not_allowed',
  )
  assert.equal(
    (await checked(db.rpc('reminder_settings', { p_membership_id: ownerMembershipId }))).length,
    0,
  )
  assert.equal((await db.rpc('create_household_invitation')).error?.code, '42501')
  const revoke = { p_invitation_id: invitation.id }
  assert.equal(await checked(db.rpc('revoke_household_invitation', revoke)), false)
  assert.equal(await checked(owner.supabase.rpc('revoke_household_invitation', revoke)), true)
  assert.equal(
    (await checked(db.from('households').update({ name: 'Denied' }).eq('id', house).select('id')))
      .length,
    0,
  )
  const [settings] = await checked(
    owner.supabase.rpc('reminder_settings', { p_membership_id: ownerMembershipId }),
  )
  assert.equal(settings.time_zone, 'Europe/Rome')
  assert.equal(settings.subscribed, false)
  assert.equal(
    (await checked(owner.supabase.from('households').select('name').eq('id', house).single())).name,
    'Shopping tests',
  )
  await changeMembership(owner, guest, 'remove')
  assert.equal(await access(false), initial)
  for (const path of [
    '/',
    '/inventory',
    '/inventory?add=1',
    '/inventory?edit=' + id,
    '/inventory?stock=' + id,
    '/shopping-list?restock=' + id,
    '/activity',
  ]) {
    const html = await (await get(path)).text()
    assert.ok(
      !html.includes('Private lentils') && !html.includes('Shopping tests'),
      'removed membership disclosed private data',
    )
  }
})

test(
  'stock steps, movement forms and archive reject a changed actor within the same Household',
  chromeOnly,
  async (t) => {
    const { page, owner, member, houseId } = await pantryBrowser(t)
    const id = await add(owner, houseId, 'Shared oats', 'Pantry')
    const stock = '/inventory?stock=' + id
    for (const [path, name] of [
      ['/inventory', 'Restock Shared oats'],
      [stock, 'Save stock movement'],
      ['/shopping-list?restock=' + id, 'Confirm purchase'],
      [stock, 'Archive product'],
    ]) {
      await signInBrowser(page, member)
      await page.goto(app + path, { waitUntil: 'networkidle' })
      if (name === 'Save stock movement') await page.getByLabel('Movement').selectOption('restock')
      if (name === 'Save stock movement' || name === 'Confirm purchase')
        await page.locator('#stock-amount').fill('2')
      await signInBrowser(page, owner)
      await page.getByRole('button', { name, exact: true }).click()
      await page.getByText(/Sign in with the account/).waitFor()
      const product = await checked(
        owner.supabase.from('products').select('quantity::text,archived_at').eq('id', id).single(),
      )
      assert.deepEqual(product, { quantity: '0', archived_at: null })
      assert.equal(
        (await checked(owner.supabase.from('stock_history').select('id').eq('product_id', id)))
          .length,
        0,
      )
    }
  },
)

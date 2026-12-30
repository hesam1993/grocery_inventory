import { confirmedSession } from '../../supabase/tests/helpers/confirmed-session.mjs'

const {
  APP_TEST_URL: app,
  SUPABASE_TEST_URL: url,
  SUPABASE_TEST_KEY: key,
  SUPABASE_TEST_ADMIN_KEY: adminKey,
  PROFILE_FILE: file,
} = process.env
const size = Number(process.env.PROFILE_PRODUCTS || 10)
const warm = Number(process.env.PROFILE_WARM || 20)
if (
  !file ||
  !Number.isFinite(Number(process.env.PROFILE_START)) ||
  ![10, 1001].includes(size) ||
  ![url, app].every((x) => new URL(x).hostname === '127.0.0.1') ||
  !Number.isInteger(warm) ||
  warm < 1 ||
  warm > 100
)
  throw Error('Expected local release environment, 10 or 1001 Products and 1–100 warm samples')

async function checked(call) {
  const { data, error } = await call
  if (error) throw Error('fixture')
  return data
}

export async function signIn(page, name) {
  const { supabase: db, cookie } = await confirmedSession({ url, key, adminKey }, name)
  await page.context().addCookies(
    cookie()
      .split('; ')
      .map((pair) => {
        const i = pair.indexOf('=')
        return { name: pair.slice(0, i), value: pair.slice(i + 1), url: app }
      }),
  )
  return db
}

async function setup(page) {
  return seed(await signIn(page, 'Profiler'))
}

export async function seed(db) {
  await checked(db.rpc('create_household', { p_name: 'Benchmark' }))
  const { house_id } = await checked(db.from('members').select('house_id').single())
  const { id } = await checked(db.from('categories').select('id').eq('name', 'Pantry').single())
  let target
  for (let i = 0; i < size; i++) {
    const product = await checked(
      db.rpc('create_product_with_stock', {
        p_household_id: house_id,
        p_category_id: id,
        p_unit: 'each',
        p_name: i ? 'Seed ' + i : 'Alpha',
        p_replenish: true,
        // At most 101 rounds of ten increments, plus the opening unit.
        p_minimum: '1050',
        p_target: '1100',
        p_opening_quantity: '1',
        p_request_id: crypto.randomUUID(),
      }),
    )
    if (!i) target = product
  }
  return target
}

export { app, file, setup, size, warm }

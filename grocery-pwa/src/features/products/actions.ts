'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

import { stockUnits, type StockUnit } from './stock-units'

const rowId = z.coerce.number().int().positive()
const stockUnit = z.enum(stockUnits)

function parseQuantity(value: FormDataEntryValue | null, unit: StockUnit) {
  const text = typeof value === 'string' ? value.trim() : ''
  const parts = /^(\d+)(?:\.(\d+))?$|^\.(\d+)$/.exec(text)

  if (!parts) {
    return null
  }

  const whole = parts[1] ?? '0'
  const fraction = (parts[2] ?? parts[3] ?? '').replace(/0+$/, '')

  if (fraction.length > (unit === 'each' ? 0 : 3)) {
    return null
  }

  return {
    text: fraction ? `${whole}.${fraction}` : whole,
    thousandths: BigInt(whole + fraction.padEnd(3, '0')),
  }
}

export async function saveProduct(_message: string, formData: FormData): Promise<string> {
  if (!(await getVerifiedClaims())) {
    redirect('/login')
  }

  const household = rowId.safeParse(formData.get('householdId'))
  const name = z.string().trim().min(1).safeParse(formData.get('name'))
  const category = rowId.safeParse(formData.get('category'))
  const unit = stockUnit.safeParse(formData.get('unit'))
  const product = formData.has('productId') ? rowId.safeParse(formData.get('productId')) : null
  const expectedUnit = stockUnit.safeParse(formData.get('expectedUnit'))

  if (!household.success || (product && (!product.success || !expectedUnit.success))) {
    return 'This product is unavailable.'
  }
  if (!name.success) {
    return 'Enter a product name.'
  }
  if (!category.success || !unit.success) {
    return 'Select a category and stock unit.'
  }

  const replenish = formData.has('replenish')
  const minimum = replenish ? parseQuantity(formData.get('minimum'), unit.data) : null
  const target = replenish ? parseQuantity(formData.get('target'), unit.data) : null

  if (replenish && (!minimum || !target)) {
    return unit.data === 'each'
      ? 'Enter a minimum and target using whole numbers.'
      : 'Enter a minimum and target using up to three decimal places.'
  }
  if (minimum && target && target.thousandths <= minimum.thousandths) {
    return 'The target must be greater than the minimum.'
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('save_product', {
    p_household_id: household.data,
    p_name: name.data,
    p_category_id: category.data,
    p_unit: unit.data,
    p_replenish: replenish,
    p_minimum: minimum?.text,
    p_target: target?.text,
    p_product_id: product?.data,
    p_expected_unit: expectedUnit.data,
  })

  if (error?.code === 'P1701' || error?.code === 'P1702') {
    return 'The stock unit changed or was locked. Reload this product before saving.'
  }
  if (error?.code === '42501') {
    return 'This product is unavailable.'
  }
  if (error) {
    return 'Unable to save the product. Check the settings and try again.'
  }

  revalidatePath('/inventory')
  redirect('/inventory')
}

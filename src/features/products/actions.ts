'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getVerifiedClaims } from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

import { parseQuantity, stockUnits } from './stock-units'

export type ProductActionResult =
  | { status: 'idle' | 'saved' }
  | { status: 'error' | 'review' | 'unconfirmed' | 'session-expired'; message: string }

const rowId = z.coerce.number().int().positive()
const stockUnit = z.enum(stockUnits)

const stockSubmission = z.object({
  householdId: rowId,
  productId: rowId,
  unit: stockUnit,
  requestId: z.uuid(),
  version: z.string().regex(/^\d+$/),
})

function parseStockSubmission(formData: FormData) {
  return stockSubmission.safeParse({
    householdId: formData.get('householdId'),
    productId: formData.get('productId'),
    unit: formData.get('unit'),
    requestId: formData.get('requestId'),
    version: formData.get('version'),
  })
}

function rejected(message: string): ProductActionResult {
  return { status: 'error', message }
}

const unconfirmed: ProductActionResult = {
  status: 'unconfirmed',
  message: 'We could not confirm the save. Retry to check the same request.',
}

async function matchesSession(formData: FormData) {
  const claims = await getVerifiedClaims()
  return claims && claims.sub === formData.get('actorId')
}

const sessionExpired: ProductActionResult = {
  status: 'session-expired',
  message: 'Sign in with the account that opened this form, then retry here.',
}

function revalidateProductViews() {
  revalidatePath('/inventory')
  revalidatePath('/shopping-list')
  revalidatePath('/')
}

export async function saveProduct(formData: FormData): Promise<ProductActionResult> {
  if (!(await matchesSession(formData))) {
    return sessionExpired
  }

  const household = rowId.safeParse(formData.get('householdId'))
  const name = z.string().trim().min(1).safeParse(formData.get('name'))
  const category = rowId.safeParse(formData.get('category'))
  const unit = stockUnit.safeParse(formData.get('unit'))
  const productId = rowId.safeParse(formData.get('productId')).data
  const expectedUnit = stockUnit.safeParse(formData.get('expectedUnit')).data
  const requestId = z.uuid().safeParse(formData.get('requestId')).data
  const submission = formData.has('productId')
    ? productId && expectedUnit && { productId, expectedUnit }
    : requestId && { requestId }

  if (!household.success || !submission) {
    return rejected('This product is unavailable.')
  }
  if (!name.success) {
    return rejected('Enter a product name.')
  }
  if (!category.success || !unit.success) {
    return rejected('Select a category and stock unit.')
  }

  const replenish = formData.has('replenish')
  const minimum = replenish ? parseQuantity(formData.get('minimum'), unit.data) : null
  const target = replenish ? parseQuantity(formData.get('target'), unit.data) : null

  if (replenish && (!minimum || !target)) {
    return rejected(
      unit.data === 'each'
        ? 'Enter a minimum and target using whole numbers.'
        : 'Enter a minimum and target using up to three decimal places.',
    )
  }
  if (minimum && target && target.thousandths <= minimum.thousandths) {
    return rejected('The target must be greater than the minimum.')
  }

  const openingAmount = formData.get('openingQuantity')
  const opening = parseQuantity(openingAmount || '0', unit.data)
  if (!opening) {
    return rejected(
      unit.data === 'each'
        ? 'Enter opening stock as a whole number.'
        : 'Enter opening stock using up to three decimal places.',
    )
  }

  const settings = {
    p_household_id: household.data,
    p_name: name.data,
    p_category_id: category.data,
    p_unit: unit.data,
    p_replenish: replenish,
    p_minimum: minimum?.text,
    p_target: target?.text,
  }
  const supabase = await createClient()
  const { error, status } =
    'productId' in submission
      ? await supabase.rpc('save_product', {
          ...settings,
          p_product_id: submission.productId,
          p_expected_unit: submission.expectedUnit,
        })
      : await supabase.rpc('create_product_with_stock', {
          ...settings,
          p_opening_quantity: opening.text,
          p_request_id: submission.requestId,
        })

  if (error?.code === 'P1902') {
    return { status: 'review', message: 'Restore this product before editing its settings.' }
  }
  if (error?.code === 'P1701' || error?.code === 'P1702') {
    return rejected('The stock unit changed or was locked. Reload this product before saving.')
  }
  if (error?.code === '42501') {
    return rejected('This product is unavailable.')
  }
  if (error) {
    return status === 0 || status >= 500
      ? unconfirmed
      : rejected('Unable to save the product. Check the settings and try again.')
  }

  revalidateProductViews()
  return { status: 'saved' }
}

export async function editProduct(
  _previous: ProductActionResult,
  formData: FormData,
): Promise<ProductActionResult> {
  if (!formData.has('productId')) {
    return rejected('This product is unavailable.')
  }

  const result = await saveProduct(formData)
  if (result.status === 'saved') {
    redirect('/inventory')
  }
  if (result.status === 'unconfirmed') {
    return {
      status: 'review',
      message:
        'We could not confirm the edit. Reload the product and review its settings before saving again.',
    }
  }
  return result
}

export async function changeStock(formData: FormData): Promise<ProductActionResult> {
  if (!(await matchesSession(formData))) {
    return sessionExpired
  }

  const submission = parseStockSubmission(formData)
  const movement = z.enum(['consume', 'restock', 'correction']).safeParse(formData.get('movement'))
  if (!submission.success || !movement.success) {
    return rejected('This stock request is unavailable. Reload the product and try again.')
  }

  const { householdId, productId, unit, requestId, version } = submission.data
  const amount = parseQuantity(formData.get('amount'), unit)
  if (!amount || (movement.data !== 'correction' && amount.thousandths === BigInt(0))) {
    const sign = movement.data === 'correction' ? 'a non-negative' : 'a positive'
    const precision = unit === 'each' ? 'whole number' : 'number with up to three decimal places'
    return rejected(`Enter ${sign} ${precision}.`)
  }

  const supabase = await createClient()
  const { error, status } = await supabase.rpc('record_stock_movement', {
    p_household_id: householdId,
    p_product_id: productId,
    p_movement_type: movement.data,
    p_amount: amount.text,
    p_expected_unit: unit,
    p_expected_version: movement.data === 'correction' ? version : undefined,
    p_request_id: requestId,
  })

  if (error?.code === 'P1902') {
    return { status: 'review', message: 'Restore this product before recording stock.' }
  }
  if (error?.code === 'P1802') {
    return rejected(`Only ${error.details} ${unit} remains. Enter a smaller amount.`)
  }
  if (error?.code === 'P1803') {
    return {
      status: 'review',
      message: `Stock changed to ${error.details} ${unit}. Review the current stock before submitting a correction.`,
    }
  }
  if (error?.code === 'P1702') {
    return {
      status: 'review',
      message: 'The stock unit changed. Review the product before saving.',
    }
  }
  if (error) {
    return status === 0 || status >= 500
      ? unconfirmed
      : rejected('Unable to record stock. Check the amount and try again.')
  }

  revalidateProductViews()
  return { status: 'saved' }
}

export async function changeProductArchive(formData: FormData): Promise<ProductActionResult> {
  if (!(await matchesSession(formData))) {
    return sessionExpired
  }

  const submission = parseStockSubmission(formData)
  const operation = z.enum(['archive', 'restore']).safeParse(formData.get('operation'))
  if (!submission.success || !operation.success) {
    return rejected('This product is unavailable. Reload the product and try again.')
  }

  const { householdId, productId, unit, requestId, version } = submission.data
  const restoring = operation.data === 'restore'
  const count = restoring ? parseQuantity(formData.get('count'), unit) : null

  if (restoring && !count) {
    return rejected(
      unit === 'each'
        ? 'Enter the current count as a whole number.'
        : 'Enter the current count using up to three decimal places.',
    )
  }

  const supabase = await createClient()
  const { error, status } = await supabase.rpc('change_product_archive', {
    p_household_id: householdId,
    p_product_id: productId,
    p_operation: operation.data,
    p_expected_version: version,
    p_expected_unit: unit,
    p_request_id: requestId,
    p_count: count?.text,
  })

  if (error?.code === 'P1901') {
    return {
      status: 'review',
      message: 'This product changed. Review it before changing its archive status.',
    }
  }
  if (error?.code === '42501') {
    return rejected('This product is unavailable.')
  }
  if (error) {
    return status === 0 || status >= 500
      ? unconfirmed
      : rejected(restoring ? 'Unable to restore the product.' : 'Unable to archive the product.')
  }

  revalidateProductViews()
  return { status: 'saved' }
}

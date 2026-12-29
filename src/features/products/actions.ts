'use server'

import { revalidatePath } from 'next/cache'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'

import {
  getVerifiedClaims,
  isRejectedSession,
  matchesProductActor,
} from '@/src/features/auth/session'
import { createClient } from '@/src/lib/supabase/server'

import { parseQuantity, stockUnits } from './stock-units'

export type ProductActionResult =
  | { status: 'idle' }
  | { status: 'saved'; quantity: string }
  | { status: 'error'; message: string; quantity?: string }
  | { status: 'review' | 'unconfirmed' | 'session-expired'; message: string }

const rowId = z.coerce.number().int().positive()
const stockUnit = z.enum(stockUnits)

const stockSubmission = z.object({
  householdId: rowId,
  productId: rowId,
  unit: stockUnit,
  requestId: z.uuid(),
  version: z.string().regex(/^\d+$/),
})

const relativeStockSubmission = stockSubmission.omit({ version: true })

function stockFields(formData: FormData) {
  return {
    householdId: formData.get('householdId'),
    productId: formData.get('productId'),
    unit: formData.get('unit'),
    requestId: formData.get('requestId'),
    version: formData.get('version'),
  }
}

function rejected(message: string): ProductActionResult {
  return { status: 'error', message }
}

const unconfirmed: ProductActionResult = {
  status: 'unconfirmed',
  message: 'We could not confirm the save. Retry to check the same request.',
}

const sessionExpired: ProductActionResult = {
  status: 'session-expired',
  message: 'Sign in with the account that opened this form, then retry here.',
}

function revalidateProductViews() {
  revalidatePath('/inventory')
  revalidatePath('/shopping-list')
  revalidatePath('/activity')
  revalidatePath('/')
}

export async function saveProduct(formData: FormData): Promise<ProductActionResult> {
  if (!(await matchesProductActor(formData.get('actorId')))) {
    return sessionExpired
  }

  const household = rowId.safeParse(formData.get('householdId'))
  const name = z.string().trim().min(1).safeParse(formData.get('name'))
  const category = rowId.safeParse(formData.get('category'))
  const unit = stockUnit.safeParse(formData.get('unit'))
  const productId = rowId.safeParse(formData.get('productId')).data
  const expectedUnit = stockUnit.safeParse(formData.get('expectedUnit')).data
  const requestId = z.uuid().safeParse(formData.get('requestId')).data
  const version = z.string().regex(/^\d+$/).safeParse(formData.get('version')).data
  const edit = productId &&
    expectedUnit &&
    version && {
      p_product_id: productId,
      p_expected_unit: expectedUnit,
      p_expected_version: version,
    }
  if (!household.success || !requestId || (formData.has('productId') && !edit)) {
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

  const quantity = parseQuantity(formData.get('quantity'), unit.data)
  if (!quantity) {
    return rejected(
      unit.data === 'each'
        ? 'Enter the on-hand count as a non-negative whole number.'
        : 'Enter a non-negative quantity with up to three decimal places.',
    )
  }

  const settings = {
    p_request_id: requestId,
    p_household_id: household.data,
    p_name: name.data,
    p_category_id: category.data,
    p_unit: unit.data,
    p_replenish: replenish,
    p_minimum: minimum?.text,
    p_target: target?.text,
  }
  const supabase = await createClient()
  const { data, error, status } = edit
    ? await supabase.rpc('edit_product_with_stock', {
        ...settings,
        ...edit,
        p_quantity: quantity.text,
      })
    : await supabase.rpc('create_product_with_stock', {
        ...settings,
        p_opening_quantity: quantity.text,
      })

  if (isRejectedSession(error)) return sessionExpired
  if (error?.code === 'P1803') {
    return {
      status: 'review',
      message:
        'This product changed. Nothing was saved. Review the latest values before trying again.',
    }
  }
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
  redirect(data ? `/inventory?saved=${data}#product-${data}` : '/inventory', RedirectType.replace)
}

const stepSubmission = relativeStockSubmission.extend({
  actorId: z.uuid(),
  movement: z.enum(['consume', 'restock']),
})

export type StepMovement = z.infer<typeof stepSubmission>['movement']

async function recordMovement(
  request: Omit<z.infer<typeof stockSubmission>, 'version'> & { version?: string },
  movement: StepMovement | 'correction',
  amount: string,
) {
  const supabase = await createClient()
  const {
    data: quantity,
    error,
    status,
  } = await supabase.rpc('record_stock_movement', {
    p_household_id: request.householdId,
    p_product_id: request.productId,
    p_movement_type: movement,
    p_amount: amount,
    p_expected_unit: request.unit,
    p_expected_version: movement === 'correction' ? request.version : undefined,
    p_request_id: request.requestId,
  })
  return { quantity, error, uncertain: error && (status === 0 || status >= 500) }
}

export async function stepStock(input: unknown): Promise<ProductActionResult> {
  const request = stepSubmission.safeParse(input)
  if (!request.success) return rejected('Reload inventory before changing stock.')
  if (!(await matchesProductActor(request.data.actorId))) return sessionExpired

  const { quantity, error, uncertain } = await recordMovement(
    request.data,
    request.data.movement,
    'step',
  )
  if (uncertain) return unconfirmed
  if (isRejectedSession(error)) return sessionExpired
  if (error?.code === '42501') return rejected('Product unavailable. Check your household access.')
  revalidateProductViews()
  if (error?.code === 'P1802') {
    return { status: 'error', message: 'Already out of stock.', quantity: error.details }
  }
  if (error) return rejected('Stock could not be changed. Review the product and try again.')
  if (quantity === null) return unconfirmed
  return { status: 'saved', quantity }
}

export async function changeStock(formData: FormData): Promise<ProductActionResult> {
  if (!(await matchesProductActor(formData.get('actorId')))) {
    return sessionExpired
  }

  const movement = z.enum(['consume', 'restock', 'correction']).safeParse(formData.get('movement'))
  const schema = movement.data === 'restock' ? relativeStockSubmission : stockSubmission
  const submission = schema.safeParse(stockFields(formData))
  if (!submission.success || !movement.success) {
    return rejected('This stock request is unavailable. Reload the product and try again.')
  }

  const { unit } = submission.data
  const amount = parseQuantity(formData.get('amount'), unit)
  if (!amount || (movement.data !== 'correction' && amount.thousandths === BigInt(0))) {
    const sign = movement.data === 'correction' ? 'a non-negative' : 'a positive'
    const precision = unit === 'each' ? 'whole number' : 'number with up to three decimal places'
    return rejected(`Enter ${sign} ${precision}.`)
  }

  const { error, uncertain } = await recordMovement(submission.data, movement.data, amount.text)
  if (uncertain) return unconfirmed
  if (isRejectedSession(error)) return sessionExpired
  if (error?.code === 'P1902') {
    return { status: 'review', message: 'Restore this product before recording stock.' }
  }
  if (error?.code === 'P1802') {
    return rejected(`Only ${error.details} ${unit} remains. Enter a smaller amount.`)
  }
  if (error?.code === 'P1803') {
    return {
      status: 'review',
      message: `This product changed. Current stock is ${error.details} ${unit}. Review it before correcting the count.`,
    }
  }
  if (error?.code === 'P1702') {
    return {
      status: 'review',
      message: 'The stock unit changed. Review the product before saving.',
    }
  }
  if (error) return rejected('Unable to record stock. Check the amount and try again.')

  revalidateProductViews()
  redirect(formData.has('purchase') ? '/shopping-list' : '/inventory', RedirectType.replace)
}

export async function changeProductArchive(formData: FormData): Promise<ProductActionResult> {
  const claims = await getVerifiedClaims()
  if (!claims || claims.sub !== formData.get('actorId')) {
    return sessionExpired
  }

  const submission = stockSubmission.safeParse(stockFields(formData))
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
  redirect(restoring ? '/inventory' : '/inventory?archived=1', RedirectType.replace)
}

const pantryOperation = z.enum(['undo', 'dismiss'])
export type PantryOperation = z.infer<typeof pantryOperation>

export async function resolvePantryAction(
  householdId: number,
  token: string,
  operation: PantryOperation,
) {
  if (
    !z.number().int().positive().safeParse(householdId).success ||
    !z.uuid().safeParse(token).success ||
    !pantryOperation.safeParse(operation).success ||
    !(await getVerifiedClaims())
  ) {
    revalidateProductViews()
    return 'unavailable'
  }
  const supabase = await createClient()
  const { data, error, status } = await supabase.rpc(
    operation === 'undo' ? 'undo_pantry_action' : 'dismiss_pantry_action',
    { p_household_id: householdId, p_token: token },
  )
  if (error && (status === 0 || status >= 500)) return 'unconfirmed'
  revalidateProductViews()
  return error ? 'unavailable' : (data ?? 'dismissed')
}

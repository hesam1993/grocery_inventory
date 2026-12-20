export const stockUnits = ['each', 'g', 'kg', 'mL', 'L'] as const

export type StockUnit = (typeof stockUnits)[number]

export function parseQuantity(value: FormDataEntryValue | null, unit: StockUnit) {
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

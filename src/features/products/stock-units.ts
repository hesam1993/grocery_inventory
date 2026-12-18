export const stockUnits = ['each', 'g', 'kg', 'mL', 'L'] as const

export type StockUnit = (typeof stockUnits)[number]

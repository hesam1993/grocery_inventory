const pageSize = 25
export const historyLimit = pageSize + 1

export function historyPage<T extends { id: number }>(rows: T[] | null) {
  const entries = rows?.slice(0, pageSize)
  const older = rows && rows.length > pageSize ? entries?.at(-1)?.id : undefined
  return { entries, older }
}

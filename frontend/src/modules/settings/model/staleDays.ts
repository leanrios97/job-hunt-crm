export const MIN_STALE_DAYS = 1
export const MAX_STALE_DAYS = 365

/** Days without contact before an active application is stale, or null when the input is invalid. */
export function parseStaleDays(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const days = Number(trimmed)
  return Number.isInteger(days) && days >= MIN_STALE_DAYS && days <= MAX_STALE_DAYS ? days : null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const pad = (n: number) => String(n).padStart(2, '0')

/** An ISO date moved by whole weeks. Plain calendar arithmetic in UTC: no zone or DST can shift the day. */
export function shiftWeek(iso: string, weeks: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + weeks * 7))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** Whether a `YYYY-MM-DD` string names a day that exists (no month 13, no February 30, year 1 or later). */
function isRealDate(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number)
  if (y < 1) return false
  // setUTCFullYear, unlike Date.UTC, does not map years 0-99 to 1900-1999.
  const date = new Date(0)
  date.setUTCFullYear(y, m - 1, d)
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/** The `week` query value for the API: a real ISO date, or undefined for the current week. */
export function weekParam(value: string | null | undefined): string | undefined {
  return value && ISO_DATE.test(value) && isRealDate(value) ? value : undefined
}

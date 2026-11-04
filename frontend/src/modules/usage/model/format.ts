/** Number formats of the usage screens, in the UI's Intl locale. */

/** USD with cents, or four decimals for sub-cent amounts so they never read as 0.00. */
export function formatUsd(value: number, locale: string): string {
  const abs = Math.abs(value)
  const digits = abs === 0 || abs >= 0.01 ? 2 : 4
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** A price per million tokens: 2 to 4 decimals, as many as it has. */
export function formatRate(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value)
}

/** Token counts: exact below ten thousand, compact above (12.3K, 4.5M). */
export function formatTokens(value: number, locale: string): string {
  if (Math.abs(value) < 10_000) return new Intl.NumberFormat(locale).format(value)
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

export function formatShare(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value)
}

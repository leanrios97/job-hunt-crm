/** Number formats of the usage screens, in the UI's Intl locale. */

/** The backend reports every amount and price in this currency. */
export const CURRENCY = 'USD'

/** An amount in CURRENCY with between `minDigits` and `maxDigits` decimals. */
function formatMoney(value: number, locale: string, minDigits: number, maxDigits: number): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: CURRENCY,
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(value)
}

/** USD with cents, or four decimals for sub-cent amounts so they never read as 0.00. */
export function formatUsd(value: number, locale: string): string {
  const abs = Math.abs(value)
  const digits = abs === 0 || abs >= 0.01 ? 2 : 4
  return formatMoney(value, locale, digits, digits)
}

/** A chart axis label: 2 to 3 decimals, so a half tick such as 0.025 is not rounded up to 0.03. */
export function formatAxisUsd(value: number, locale: string): string {
  return formatMoney(value, locale, 2, 3)
}

/** A price per million tokens: 2 to 4 decimals, as many as it has. */
export function formatRate(value: number, locale: string): string {
  return formatMoney(value, locale, 2, 4)
}

/** Token counts: exact below ten thousand, compact above (12.3K, 4.5M). */
export function formatTokens(value: number, locale: string): string {
  if (Math.abs(value) < 10_000) return new Intl.NumberFormat(locale).format(value)
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

export function formatShare(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value)
}

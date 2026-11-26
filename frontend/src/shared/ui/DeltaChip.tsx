import { useTranslation } from 'react-i18next'
import { localeFor } from '../i18n'

/**
 * Change of a rate in percentage points. Direction is carried by an arrow glyph and the signed
 * number, never by colour alone. `null` (no data on either side) renders a neutral "no comparison".
 */
export function DeltaChip({ points }: { points: number | null | undefined }) {
  const { t, i18n } = useTranslation()
  if (points === null || points === undefined) {
    return (
      <span className="inline-flex items-center rounded bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-ink-2">
        {t('delta.none')}
      </span>
    )
  }
  // Direction follows the value as displayed: -0.04 rounds to 0.0 and must read as neutral.
  const rounded = Math.round(points * 10) / 10
  const value = new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(rounded + 0)
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat'
  const style = {
    up: 'bg-s-offer/10 text-s-offer ring-s-offer/30',
    down: 'bg-danger-soft text-danger ring-danger/30',
    flat: 'bg-surface-2 text-ink-2 ring-line',
  }[direction]
  const arrow = { up: '▲', down: '▼', flat: '▬' }[direction]
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ring-1 ${style}`}>
      <span aria-hidden="true">{arrow}</span>{" "}
      {`${value} pp`}
    </span>
  )
}

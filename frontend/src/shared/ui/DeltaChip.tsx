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
      <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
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
    up: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    down: 'bg-red-50 text-red-800 ring-red-200',
    flat: 'bg-slate-100 text-slate-700 ring-slate-200',
  }[direction]
  const arrow = { up: '▲', down: '▼', flat: '▬' }[direction]
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ring-1 ${style}`}>
      <span aria-hidden="true">{arrow}</span>{" "}
      {`${value} pp`}
    </span>
  )
}

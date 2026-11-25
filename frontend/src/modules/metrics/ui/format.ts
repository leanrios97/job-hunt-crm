import { useTranslation } from 'react-i18next'
import { localeFor } from '../../../shared/i18n'

export function usePercent() {
  const { i18n } = useTranslation()
  const format = new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), { style: 'percent', maximumFractionDigits: 0 })
  return (rate: number | null) => (rate === null ? '—' : format.format(rate))
}

export function useDays() {
  const { i18n } = useTranslation()
  const format = new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), { maximumFractionDigits: 1 })
  return (days: number) => format.format(days)
}

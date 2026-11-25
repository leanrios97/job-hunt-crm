import { useTranslation } from 'react-i18next'

/** A small notice for a block of the effective payload the server could not assemble: the form keeps its standard values. */
export function UnavailableNotice() {
  const { t } = useTranslation()
  return (
    <p role="note" className="text-xs text-amber-900">
      {t('opportunities.params.unavailable')}
    </p>
  )
}

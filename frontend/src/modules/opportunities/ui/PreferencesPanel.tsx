import { useTranslation } from 'react-i18next'
import { Card } from '../../../shared/ui'
import { SearchParameters } from './SearchParameters'

/**
 * The inbox's preferences card. The form itself is the shared `SearchParameters`, the same one the
 * Settings page shows, so both entry points edit the same preferences in the same way.
 */
export function PreferencesPanel({ onSaved }: { onSaved?: () => void }) {
  const { t } = useTranslation()
  return (
    <Card title={t('opportunities.prefs.title')} className="mb-4">
      <SearchParameters onSaved={onSaved} />
    </Card>
  )
}

import { useTranslation } from 'react-i18next'
import type { CatalogBlocker } from '../../../catalogs'

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Visible reason for a disabled flag control, from the catalog rule that blocks it. */
export function useBlockerText() {
  const { t } = useTranslation()
  return (blocker: CatalogBlocker | null): string | undefined => {
    switch (blocker) {
      case 'closed':
        return t('settings.catalog.blocked.closed')
      case 'countsAsActive':
        return t('settings.catalog.blocked.countsAsActive')
      case 'default':
        return t('settings.catalog.blocked.deactivateDefault')
      case 'inactive':
        return t('settings.catalog.blocked.inactiveDefault')
      default:
        return undefined
    }
  }
}

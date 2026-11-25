import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader, Tabs } from '../../../shared/ui'
import { CATALOG_KINDS, CatalogEditor } from '../../catalogs'
import { SearchParameters } from '../../opportunities'
import { FollowUpSettings } from './FollowUpSettings'

/** Settings: one screen split into tabs (`?tab=general|statuses|sources|stages`). */
export function SettingsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <Tabs
        label={t('settings.tabs.label')}
        tabs={[
          {
            id: 'general',
            label: t('settings.tabs.general'),
            content: (
              <SettingsSection title={t('settings.followUp.title')} help={t('settings.followUp.help')}>
                <FollowUpSettings />
              </SettingsSection>
            ),
          },
          {
            id: 'search',
            label: t('settings.tabs.search'),
            content: (
              <SettingsSection title={t('settings.searchParameters.title')} help={t('settings.searchParameters.help')}>
                <SearchParameters />
              </SettingsSection>
            ),
          },
          ...CATALOG_KINDS.map((kind) => ({
            id: kind,
            label: t(`settings.tabs.${kind}`),
            content: (
              <SettingsSection title={t(`settings.${kind}.title`)} help={t(`settings.${kind}.help`)}>
                <CatalogEditor kind={kind} />
              </SettingsSection>
            ),
          })),
        ]}
      />
    </>
  )
}

function SettingsSection({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="card">
      <div className="card-title">
        <h2 id={id}>{title}</h2>
      </div>
      <div className="p-4">
        <p className="mb-3 max-w-prose text-xs text-slate-600">{help}</p>
        {children}
      </div>
    </section>
  )
}

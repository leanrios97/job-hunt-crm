import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader, Tabs } from '../../../shared/ui'
import { CatalogEditor } from './catalogs/CatalogEditor'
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
            id: 'statuses',
            label: t('settings.tabs.statuses'),
            content: (
              <SettingsSection title={t('settings.statuses.title')} help={t('settings.statuses.help')}>
                <CatalogEditor kind="statuses" />
              </SettingsSection>
            ),
          },
          {
            id: 'sources',
            label: t('settings.tabs.sources'),
            content: (
              <SettingsSection title={t('settings.sources.title')} help={t('settings.sources.help')}>
                <CatalogEditor kind="sources" />
              </SettingsSection>
            ),
          },
          {
            id: 'stages',
            label: t('settings.tabs.stages'),
            content: (
              <SettingsSection title={t('settings.stages.title')} help={t('settings.stages.help')}>
                <CatalogEditor kind="stages" />
              </SettingsSection>
            ),
          },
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

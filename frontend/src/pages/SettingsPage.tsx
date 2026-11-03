import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../api/client'
import { useAppSettings, useSaveAppSettings } from '../api/hooks'
import { ErrorMessage, Loading, PageHeader, TextField } from '../components/ui'
import { CatalogEditor } from '../features/settings/CatalogEditor'

export function SettingsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <div className="space-y-4">
        <SettingsSection title={t('settings.followUp.title')}>
          <StaleDaysForm />
        </SettingsSection>
        <SettingsSection title={t('settings.statuses.title')} description={t('settings.statuses.help')}>
          <CatalogEditor kind="statuses" />
        </SettingsSection>
        <SettingsSection title={t('settings.sources.title')} description={t('settings.catalog.help')}>
          <CatalogEditor kind="sources" />
        </SettingsSection>
        <SettingsSection title={t('settings.stages.title')} description={t('settings.catalog.help')}>
          <CatalogEditor kind="stages" />
        </SettingsSection>
      </div>
    </>
  )
}

function SettingsSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="card">
      <div className="card-title">
        <h2 id={id}>{title}</h2>
      </div>
      <div className="p-4">
        {description && <p className="mb-3 max-w-prose text-xs text-slate-600">{description}</p>}
        {children}
      </div>
    </section>
  )
}

const MIN_DAYS = 1
const MAX_DAYS = 365

function StaleDaysForm() {
  const { data, isLoading, error } = useAppSettings()
  // Lives here so the confirmation survives the re-mount caused by the refetched value.
  const [saved, setSaved] = useState(false)
  if (isLoading) return <Loading />
  if (!data) return <ErrorMessage error={error} />
  // Keyed so a refetched value resets the field instead of syncing it in an effect.
  return <StaleDaysFields key={data.stale_after_days} initial={data.stale_after_days} saved={saved} setSaved={setSaved} />
}

function StaleDaysFields({ initial, saved, setSaved }: { initial: number; saved: boolean; setSaved: (saved: boolean) => void }) {
  const { t } = useTranslation()
  const save = useSaveAppSettings()
  const [value, setValue] = useState(String(initial))
  const [invalid, setInvalid] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const days = Number(value)
    if (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS) {
      setInvalid(true)
      setSaved(false)
      return
    }
    setInvalid(false)
    save.mutate({ stale_after_days: days }, { onSuccess: () => setSaved(true) })
  }

  const error = invalid ? t('settings.followUp.invalid') : fieldErrors(save.error).stale_after_days

  return (
    // noValidate: our own message renders next to the field instead of the browser bubble.
    <form onSubmit={submit} noValidate className="flex flex-wrap items-start gap-3">
      <TextField
        className="w-full max-w-md"
        label={t('settings.followUp.staleDays')}
        hint={t('settings.followUp.hint')}
        type="number"
        inputMode="numeric"
        min={MIN_DAYS}
        max={MAX_DAYS}
        step={1}
        required
        value={value}
        error={error}
        onChange={(e) => {
          setValue(e.target.value)
          setSaved(false)
        }}
      />
      <div className="mt-5 flex items-center gap-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('settings.followUp.save')}
        </button>
        <span role="status" className="text-xs text-emerald-700">
          {saved ? t('common.saved') : ''}
        </span>
      </div>
      {save.error && !error && <ErrorMessage error={save.error} />}
    </form>
  )
}

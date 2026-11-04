import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../../shared/api'
import { ErrorMessage, Skeleton, SkeletonRegion, TextField } from '../../../shared/ui'
import { useAppSettings, useSaveAppSettings } from '../hooks'
import { MAX_STALE_DAYS, MIN_STALE_DAYS, parseStaleDays } from '../model/staleDays'

/** Days without contact before an active application needs follow-up. */
export function FollowUpSettings() {
  const { data, isLoading, error } = useAppSettings()
  if (isLoading)
    return (
      <SkeletonRegion>
        <Skeleton className="h-8 w-full max-w-md" />
      </SkeletonRegion>
    )
  if (!data) return <ErrorMessage error={error} />
  // Keyed so a refetched value resets the field instead of syncing it in an effect.
  return <StaleDaysForm key={data.stale_after_days} initial={data.stale_after_days} />
}

function StaleDaysForm({ initial }: { initial: number }) {
  const { t } = useTranslation()
  const save = useSaveAppSettings()
  const [value, setValue] = useState(String(initial))
  const [invalid, setInvalid] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const days = parseStaleDays(value)
    setInvalid(days === null)
    if (days !== null) save.mutate({ stale_after_days: days })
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
        min={MIN_STALE_DAYS}
        max={MAX_STALE_DAYS}
        step={1}
        required
        value={value}
        error={error}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="submit" className="btn btn-primary mt-5" disabled={save.isPending}>
        {save.isPending ? t('common.saving') : t('settings.followUp.save')}
      </button>
    </form>
  )
}

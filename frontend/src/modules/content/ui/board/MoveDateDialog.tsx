import { useState } from 'react'
import { TextField } from '../../../../shared/ui'
import { useContentT } from '../../i18n'
import { fromDatetimeLocal, toDatetimeLocal } from '../../model/dates'
import type { LocalizedErrors } from '../../model/errors'
import type { RoadmapVariantItem } from '../../model/types'
import { FormDialog } from '../common/FormDialog'

export type DatedStatus = 'scheduled' | 'published'

/** The API field each dated status asks for. */
const DATE_FIELD: Record<DatedStatus, 'scheduled_at' | 'published_at'> = {
  scheduled: 'scheduled_at',
  published: 'published_at',
}

interface MoveDateDialogProps {
  item: RoadmapVariantItem
  status: DatedStatus
  pending: boolean
  /** Errors of the last failed save: the date field's one goes under it, the rest on top. */
  errors?: LocalizedErrors
  /** Called with the API value of the chosen date and time. */
  onSubmit: (value: string) => void
  onCancel: () => void
  /** The current time; injectable for tests. */
  now?: () => Date
}

/** The starting value: a schedule only while it is still ahead, a publication date from now. */
function initialValue(item: RoadmapVariantItem, status: DatedStatus, now: Date): string {
  if (status === 'published') return toDatetimeLocal(now.toISOString())
  const scheduled = item.scheduled_at ? new Date(item.scheduled_at) : null
  return scheduled && scheduled.getTime() > now.getTime() ? toDatetimeLocal(item.scheduled_at) : ''
}

/**
 * Asks the date a publication needs before it is scheduled or marked as published. A schedule
 * starts from the one the publication already had if it is still in the future; a publication
 * date starts from now. The dialog stays open on a failed save, keeping what was typed.
 */
export function MoveDateDialog({ item, status, pending, errors, onSubmit, onCancel, now = () => new Date() }: MoveDateDialogProps) {
  const t = useContentT()
  const scheduling = status === 'scheduled'
  const [value, setValue] = useState(() => initialValue(item, status, now()))
  const [missing, setMissing] = useState(false)
  // A server error on the field is hidden once the value changes, until the next save answers.
  const [edited, setEdited] = useState(false)
  const fieldError = missing ? t('common.required') : edited ? undefined : errors?.fields[DATE_FIELD[status]]

  const submit = () => {
    const api = fromDatetimeLocal(value)
    if (!api) {
      setMissing(true)
      return
    }
    setEdited(false)
    onSubmit(api)
  }

  return (
    <FormDialog
      title={t(scheduling ? 'overview.move.scheduleTitle' : 'overview.move.publishTitle')}
      submitLabel={t(scheduling ? 'overview.move.scheduleSubmit' : 'overview.move.publishSubmit')}
      onClose={onCancel}
      onSubmit={submit}
      pending={pending}
      errors={errors}
    >
      <p className="text-sm text-slate-700">
        <span className="font-medium">{item.piece_title}</span> · {t(`platforms.${item.platform}`)} · {item.handle}
      </p>
      <TextField
        label={t(scheduling ? 'fields.scheduledAt' : 'fields.publishedAt')}
        type="datetime-local"
        data-autofocus
        aria-required="true"
        value={value}
        error={fieldError}
        onChange={(e) => {
          setValue(e.target.value)
          setMissing(false)
          setEdited(true)
        }}
      />
    </FormDialog>
  )
}

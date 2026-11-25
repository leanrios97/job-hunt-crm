import { useState } from 'react'
import { ALL } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { fromDatetimeLocal, toDatetimeLocal } from '../../model/dates'
import { localizeErrors } from '../../model/errors'
import { VARIANT_STATUSES, type Piece, type PlatformVariant, type VariantStatus } from '../../model/types'
import { FormDialog } from '../common/FormDialog'

interface VariantDialogProps {
  piece: Piece
  variant?: PlatformVariant
  onClose: () => void
}

/** Creates (or edits) the publication of a piece on one account of its project. */
export function VariantDialog({ piece, variant, onClose }: VariantDialogProps) {
  const t = useContentT()
  const save = content.variants.useSave()
  const accounts = content.accounts.useList({ ...ALL, project: piece.project })
  const [account, setAccount] = useState(variant ? String(variant.account) : '')
  const [status, setStatus] = useState<VariantStatus>(variant?.status ?? 'draft')
  const [scheduledAt, setScheduledAt] = useState(toDatetimeLocal(variant?.scheduled_at))
  const [publishedAt, setPublishedAt] = useState(toDatetimeLocal(variant?.published_at))
  const [url, setUrl] = useState(variant?.url ?? '')
  const [caption, setCaption] = useState(variant?.caption ?? '')
  const errors = localizeErrors(save.error)

  const options = (accounts.data?.results ?? []).map((a) => ({ value: String(a.id), label: `${t(`platforms.${a.platform}`)} · ${a.handle}` }))
  const noAccounts = accounts.isSuccess && options.length === 0

  const submit = () =>
    save.mutate(
      {
        id: variant?.id,
        data: {
          ...(variant ? {} : { piece: piece.id }),
          account: Number(account),
          status,
          scheduled_at: fromDatetimeLocal(scheduledAt),
          published_at: fromDatetimeLocal(publishedAt),
          url: url.trim(),
          caption,
        },
      },
      {
        onSuccess: () => {
          toast.success(translate('toasts.variantSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog
      title={variant ? t('variants.edit') : t('variants.new')}
      onClose={onClose}
      onSubmit={submit}
      pending={save.isPending}
      errors={errors}
      disabled={noAccounts}
    >
      <SelectField
        label={t('fields.account')}
        required
        data-autofocus
        emptyLabel={t('fields.chooseAccount')}
        options={options}
        value={account}
        error={errors.fields.account ?? errors.fields.piece}
        hint={noAccounts ? t('variants.noAccounts') : undefined}
        onChange={(e) => setAccount(e.target.value)}
      />
      <SelectField
        label={t('fields.status')}
        value={status}
        error={errors.fields.status}
        options={VARIANT_STATUSES.map((s) => ({ value: s, label: t(`variantStatuses.${s}`) }))}
        onChange={(e) => setStatus(e.target.value as VariantStatus)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('fields.scheduledAt')} type="datetime-local" value={scheduledAt} error={errors.fields.scheduled_at} onChange={(e) => setScheduledAt(e.target.value)} />
        <TextField label={t('fields.publishedAt')} type="datetime-local" value={publishedAt} error={errors.fields.published_at} onChange={(e) => setPublishedAt(e.target.value)} />
      </div>
      <TextField label={t('fields.variantUrl')} type="url" value={url} error={errors.fields.url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
      <TextAreaField label={t('fields.caption')} value={caption} error={errors.fields.caption} onChange={(e) => setCaption(e.target.value)} />
    </FormDialog>
  )
}

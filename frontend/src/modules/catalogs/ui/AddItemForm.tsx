import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../../shared/api'
import { SelectField, TextField } from '../../../shared/ui'
import { useCreateCatalogItem } from '../hooks'
import { STATUS_COLORS, type CatalogKind, type StatusColor } from '../model/types'
import { errorText } from './text'

export function AddItemForm({ kind }: { kind: CatalogKind }) {
  const { t } = useTranslation()
  const create = useCreateCatalogItem(kind)
  const [label, setLabel] = useState('')
  const [color, setColor] = useState<StatusColor>('slate')
  const isStatus = kind === 'statuses'
  const errors = fieldErrors(create.error)
  const nameError = errors.label ?? errors.key ?? (create.error && !errors.color ? errorText(create.error) : undefined)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!label.trim()) return
    create.mutate({ label: label.trim(), ...(isStatus ? { color } : {}) }, { onSuccess: () => setLabel('') })
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-start gap-2">
      <TextField
        className="w-64"
        label={t(`settings.${kind}.newLabel`)}
        value={label}
        maxLength={80}
        error={nameError}
        onChange={(e) => setLabel(e.target.value)}
      />
      {isStatus && (
        <SelectField
          label={t('settings.statuses.newColor')}
          options={STATUS_COLORS.map((c) => ({ value: c, label: t(`settings.colors.${c}`) }))}
          value={color}
          error={errors.color}
          onChange={(e) => setColor(e.target.value as StatusColor)}
        />
      )}
      <button type="submit" className="btn btn-primary mt-5" disabled={!label.trim() || create.isPending}>
        {t(`settings.${kind}.add`)}
      </button>
    </form>
  )
}

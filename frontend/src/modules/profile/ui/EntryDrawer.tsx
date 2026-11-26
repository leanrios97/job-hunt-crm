import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors, unmappedErrors } from '../../../shared/api'
import { ComboboxField, Drawer, ErrorMessage, SelectField, TextAreaField, TextField } from '../../../shared/ui'
import { isDirty, toForm, toPayload, type FieldDef, type FormValues, type SaveMutation } from '../model/fields'
import type { Id } from '../../../shared/api'
import { HighlightsEditor } from './HighlightsEditor'
import { useDiscardGuard } from './useDiscardGuard'

interface EntryDrawerProps {
  title: string
  fields: FieldDef[]
  save: SaveMutation
  /** The entry being edited; omitted to create one. */
  item?: { id: Id }
  /** Extra payload for a new entry (e.g. its `order` at the end of the list). */
  createDefaults?: Record<string, unknown>
  onClose: () => void
  /** Asks to delete the edited entry (the caller confirms first). */
  onDelete?: () => void
  /** Extra footer controls, e.g. move earlier/later for a skill. */
  footerExtra?: ReactNode
  /** Per-field suggestions for a free-text field, e.g. existing skill categories. */
  suggestions?: Record<string, string[]>
  /** Focus target on close when the opener is gone (e.g. the entry was deleted). */
  returnFocus?: () => HTMLElement | null
}

/**
 * Create/edit form for one profile entry, in a side drawer. Closing it with unsaved edits
 * asks first. The caller resets `save` before opening it.
 */
export function EntryDrawer({ title, fields, save, item, createDefaults, onClose, onDelete, footerExtra, suggestions = {}, returnFocus }: EntryDrawerProps) {
  const { t } = useTranslation()
  const formId = useId()
  const [initial] = useState<FormValues>(() => toForm(fields, item))
  const [form, setForm] = useState<FormValues>(initial)
  const { requestClose, confirmDialog } = useDiscardGuard(isDirty(fields, initial, form), onClose)
  const errors = fieldErrors(save.error)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const data = toPayload(fields, form)
    save.mutate({ id: item?.id, data: item ? data : { ...createDefaults, ...data } }, { onSuccess: onClose })
  }
  const set = (name: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: e.target.value }))

  return (
    <Drawer
      title={title}
      onClose={requestClose}
      returnFocus={returnFocus}
      footer={
        <>
          <button type="submit" form={formId} className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </button>
          <button type="button" className="btn" onClick={requestClose}>
            {t('common.cancel')}
          </button>
          {footerExtra}
          {onDelete && (
            <button type="button" className="btn btn-danger ml-auto" onClick={onDelete}>
              {t('profile.deleteEntry')}
            </button>
          )}
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const error = errors[f.name]
          if (f.type === 'highlights')
            return (
              <div key={f.name} className="sm:col-span-2">
                <HighlightsEditor
                  label={f.label}
                  hint={f.hint}
                  error={error}
                  value={(form[f.name] as string[]) ?? []}
                  onChange={(next) => setForm((v) => ({ ...v, [f.name]: next }))}
                />
              </div>
            )
          if (f.type === 'textarea')
            return (
              <TextAreaField
                key={f.name}
                className="sm:col-span-2"
                rows={4}
                label={f.label}
                hint={f.hint}
                error={error}
                required={f.required}
                value={form[f.name] as string}
                onChange={set(f.name)}
              />
            )
          if (f.type === 'select')
            return (
              <SelectField
                key={f.name}
                className={f.wide ? 'sm:col-span-2' : undefined}
                label={f.label}
                hint={f.hint}
                error={error}
                required={f.required}
                options={f.options ?? []}
                emptyLabel={f.emptyLabel}
                value={form[f.name] as string}
                onChange={set(f.name)}
              />
            )
          if (suggestions[f.name])
            return (
              <ComboboxField
                key={f.name}
                className={f.wide ? 'sm:col-span-2' : undefined}
                label={f.label}
                hint={f.hint}
                error={error}
                required={f.required}
                suggestions={suggestions[f.name]}
                value={form[f.name] as string}
                onValueChange={(next) => setForm((v) => ({ ...v, [f.name]: next }))}
              />
            )
          return (
            <TextField
              key={f.name}
              className={f.wide ? 'sm:col-span-2' : undefined}
              label={f.label}
              hint={f.hint}
              error={error}
              type={f.type ?? 'text'}
              required={f.required}
              value={form[f.name] as string}
              onChange={set(f.name)}
            />
          )
        })}
        <div className="sm:col-span-2">
          <ErrorMessage error={unmappedErrors(save.error, fields.map((f) => f.name))} />
        </div>
      </form>
      {confirmDialog}
    </Drawer>
  )
}

import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { validationError } from '../shared/api/fieldErrors'
import { useConfirm } from '../shared/ui/useConfirm'
import type { Id } from '../api/types'
import { ErrorMessage, TextAreaField, TextField } from './ui'

export interface FieldDef {
  name: string
  label: string
  type?: 'text' | 'date' | 'url' | 'number' | 'textarea'
  required?: boolean
  hint?: string
  wide?: boolean
}

interface SaveMutation {
  // Method syntax keeps parameters bivariant so typed resource mutations are assignable.
  mutate(vars: { id?: Id; data: Record<string, unknown> }, opts?: { onSuccess?: () => void }): void
  isPending: boolean
  error: unknown
}

interface SectionEditorProps<T extends { id: Id }> {
  items: T[]
  fields: FieldDef[]
  summary: (item: T) => React.ReactNode
  save: SaveMutation
  /** Runs after the user confirms; a returned promise keeps the dialog pending until it settles. */
  onDelete: (id: Id) => unknown
  addLabel: string
}

function toForm(fields: FieldDef[], item?: Record<string, unknown>) {
  return Object.fromEntries(fields.map((f) => [f.name, item?.[f.name] == null ? '' : String(item[f.name])]))
}

function toPayload(fields: FieldDef[], form: Record<string, string>) {
  return Object.fromEntries(
    fields.map((f) => {
      const v = form[f.name]
      if (f.type === 'number') return [f.name, v === '' ? 0 : Number(v)]
      if (f.type === 'date') return [f.name, v || null]
      return [f.name, v]
    }),
  )
}

/** Generic list editor for profile sections (experience, education, skills, projects). */
export function SectionEditor<T extends { id: Id }>({ items, fields, summary, save, onDelete, addLabel }: SectionEditorProps<T>) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<Id | 'new' | null>(null)
  const { confirm, confirmDialog } = useConfirm()

  return (
    <div>
      {confirmDialog}
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id} className="py-2">
            {editing === item.id ? (
              <ItemForm
                fields={fields}
                initial={toForm(fields, item as unknown as Record<string, unknown>)}
                save={save}
                id={item.id}
                onDone={() => setEditing(null)}
              />
            ) : (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">{summary(item)}</div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn-link" onClick={() => setEditing(item.id)}>
                    {t('common.edit')}
                  </button>
                  <button type="button" className="text-sm text-slate-500 hover:text-red-700" onClick={() =>
                      void confirm({
                        title: t('profile.deleteEntryConfirm'),
                        confirmLabel: t('confirm.delete'),
                        destructive: true,
                        onConfirm: () => onDelete(item.id),
                      })
                    }>
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' ? (
        <div className="mt-2 rounded-md border border-slate-200 p-3">
          <ItemForm fields={fields} initial={toForm(fields)} save={save} onDone={() => setEditing(null)} />
        </div>
      ) : (
        <button type="button" className="btn mt-2" onClick={() => setEditing('new')}>
          {addLabel}
        </button>
      )}
    </div>
  )
}

function ItemForm({
  fields,
  initial,
  save,
  id,
  onDone,
}: {
  fields: FieldDef[]
  initial: Record<string, string>
  save: SaveMutation
  id?: Id
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ id, data: toPayload(fields, form) }, { onSuccess: onDone })
  }
  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      {fields.map((f) =>
        f.type === 'textarea' ? (
          <TextAreaField
            key={f.name}
            className="md:col-span-2"
            label={f.label}
            hint={f.hint}
            required={f.required}
            value={form[f.name]}
            onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
          />
        ) : (
          <TextField
            key={f.name}
            className={f.wide ? 'md:col-span-2' : undefined}
            label={f.label}
            hint={f.hint}
            type={f.type ?? 'text'}
            required={f.required}
            value={form[f.name]}
            onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
          />
        ),
      )}
      <div className="flex items-center gap-2 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {t('common.save')}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <ErrorMessage error={validationError(save.error)} />
      </div>
    </form>
  )
}

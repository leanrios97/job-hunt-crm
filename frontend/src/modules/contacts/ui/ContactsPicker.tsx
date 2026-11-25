import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Id } from '../../../shared/api'
import type { Company } from '../../companies'
import type { Contact } from '../model/types'
import { NewContactDialog } from './NewContactDialog'

/** The contact fields the picker needs; satisfied by both `Contact` and `ContactSummary`. */
export type PickerContact = Pick<Contact, 'id' | 'full_name'> & Partial<Pick<Contact, 'company' | 'company_name'>>

interface ContactsPickerProps {
  /** Selected contact ids, as strings (form state convention). */
  value: string[]
  onChange: (value: string[]) => void
  /** Every known contact: the full list plus any already linked to the application. */
  contacts: PickerContact[]
  companies: Company[]
  /** The application's selected company id, or '' when none is chosen yet. */
  companyId: string
  error?: string
  className?: string
}

/**
 * Pick zero or more contacts for an application, or create one in a dialog.
 * Contacts of the application's company are grouped first so the usual choice is on top,
 * while every other contact stays reachable.
 */
export function ContactsPicker({ value, onChange, contacts, companies, companyId, error, className = '' }: ContactsPickerProps) {
  const { t } = useTranslation()
  const selectId = useId()
  const errorId = `${selectId}-error`
  const [creating, setCreating] = useState(false)
  // Contacts created here are shown immediately, before the invalidated list refetches.
  const [created, setCreated] = useState<Contact[]>([])

  const byId = new Map<string, PickerContact>()
  for (const c of [...contacts, ...created]) if (!byId.has(String(c.id))) byId.set(String(c.id), c)

  const selected = value.map((id) => byId.get(id)).filter((c): c is PickerContact => !!c)
  const available = [...byId.values()].filter((c) => !value.includes(String(c.id)))
  const companyName = companies.find((c) => String(c.id) === companyId)?.name
  const ofCompany = companyName ? available.filter((c) => String(c.company ?? '') === companyId) : []
  const others = available.filter((c) => !ofCompany.includes(c))

  const add = (id: string) => id && !value.includes(id) && onChange([...value, id])
  const remove = (id: Id) => onChange(value.filter((v) => v !== String(id)))

  const optionLabel = (c: PickerContact, showCompany: boolean) =>
    showCompany && c.company_name ? `${c.full_name} (${c.company_name})` : c.full_name
  const options = (list: PickerContact[], showCompany: boolean) =>
    list.map((c) => (
      <option key={c.id} value={String(c.id)}>
        {optionLabel(c, showCompany)}
      </option>
    ))

  return (
    <fieldset className={className} aria-describedby={error ? errorId : undefined}>
      <legend className="field-label">{t('common.contacts')}</legend>

      {selected.length > 0 && (
        <ul aria-label={t('applications.selectedContacts')} className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((c) => (
            <li key={c.id} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 py-0.5 pr-0.5 pl-2.5 text-sm">
              {c.full_name}
              <button
                type="button"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                aria-label={t('applications.removeContact', { name: c.full_name })}
                title={t('applications.removeContact', { name: c.full_name })}
                onClick={() => remove(c.id)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <label htmlFor={selectId} className="mb-1 block text-xs text-slate-500">
            {t('applications.addExistingContact')}
          </label>
          <select
            id={selectId}
            className="input"
            value=""
            disabled={available.length === 0}
            aria-invalid={!!error}
            onChange={(e) => add(e.target.value)}
          >
            <option value="">{available.length ? t('applications.chooseContact') : t('applications.noMoreContacts')}</option>
            {companyName ? (
              <>
                {ofCompany.length > 0 && (
                  <optgroup label={t('applications.companyContacts', { company: companyName })}>{options(ofCompany, false)}</optgroup>
                )}
                {others.length > 0 && <optgroup label={t('applications.otherContacts')}>{options(others, true)}</optgroup>}
              </>
            ) : (
              options(others, true)
            )}
          </select>
        </div>
        <button type="button" className="btn" onClick={() => setCreating(true)}>
          {t('applications.createContact')}
        </button>
      </div>
      {error && (
        <p id={errorId} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}

      {creating && (
        <NewContactDialog
          companies={companies}
          defaultCompany={companyId}
          onClose={() => setCreating(false)}
          onCreated={(contact) => {
            setCreated((list) => [...list, contact])
            add(String(contact.id))
            setCreating(false)
          }}
        />
      )}
    </fieldset>
  )
}

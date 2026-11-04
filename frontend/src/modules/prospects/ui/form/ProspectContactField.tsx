import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Company, Contact } from '../../api/types'
import type { PickerContact } from '../contacts/ContactsPicker'
import { NewContactDialog } from '../contacts/NewContactDialog'

interface ProspectContactFieldProps {
  /** Selected contact id as a string, or '' for none (form state convention). */
  value: string
  onChange: (value: string) => void
  contacts: PickerContact[]
  companies: Company[]
  /** The prospect's company id, or '' when none is chosen yet. */
  companyId: string
  error?: string
  className?: string
}

/**
 * Single-contact version of ContactsPicker: the company's contacts are grouped first,
 * every other contact stays reachable, and a new one can be created in a dialog.
 */
export function ProspectContactField({ value, onChange, contacts, companies, companyId, error, className = '' }: ProspectContactFieldProps) {
  const { t } = useTranslation()
  const selectId = useId()
  const [creating, setCreating] = useState(false)
  // Contacts created here are shown immediately, before the invalidated list refetches.
  const [created, setCreated] = useState<Contact[]>([])

  const byId = new Map<string, PickerContact>()
  for (const c of [...contacts, ...created]) if (!byId.has(String(c.id))) byId.set(String(c.id), c)
  const all = [...byId.values()]
  const companyName = companies.find((c) => String(c.id) === companyId)?.name
  const ofCompany = companyName ? all.filter((c) => String(c.company ?? '') === companyId) : []
  const others = all.filter((c) => !ofCompany.includes(c))

  const options = (list: PickerContact[], showCompany: boolean) =>
    list.map((c) => (
      <option key={c.id} value={String(c.id)}>
        {showCompany && c.company_name ? `${c.full_name} (${c.company_name})` : c.full_name}
      </option>
    ))

  return (
    <div className={className}>
      <label htmlFor={selectId} className="field-label">
        {t('common.contact')}
      </label>
      <div className="flex flex-wrap items-start gap-2">
        <select
          id={selectId}
          className="input min-w-56 flex-1"
          value={value}
          aria-invalid={!!error}
          aria-describedby={`${selectId}-hint${error ? ` ${selectId}-error` : ''}`}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('prospects.noContact')}</option>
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
        <button type="button" className="btn" onClick={() => setCreating(true)}>
          {t('applications.createContact')}
        </button>
      </div>
      <p id={`${selectId}-hint`} className="mt-1 text-xs text-slate-500">
        {t('prospects.contactHint')}
      </p>
      {error && (
        <p id={`${selectId}-error`} className="mt-1 text-xs text-red-700">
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
            onChange(String(contact.id))
            setCreating(false)
          }}
        />
      )}
    </div>
  )
}

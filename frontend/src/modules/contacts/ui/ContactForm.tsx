import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { validationError } from '../../../shared/api/fieldErrors'
import { ALL } from '../../../shared/api'
import { companies } from '../../companies'
import { contacts } from '../hooks'
import { CONTACT_LEVELS, type Contact, type ContactLevel } from '../model/types'
import { ErrorMessage, SelectField, TextAreaField, TextField } from '../../../shared/ui'

export function ContactForm({ contact, onSaved }: { contact?: Contact; onSaved?: (c: Contact) => void }) {
  const { t } = useTranslation()
  const save = contacts.useSave()
  const { data: companyList } = companies.useList(ALL)
  const [form, setForm] = useState({
    full_name: contact?.full_name ?? '',
    role: contact?.role ?? '',
    level: (contact?.level ?? '') as ContactLevel | '',
    company: contact?.company ? String(contact.company) : '',
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    linkedin_url: contact?.linkedin_url ?? '',
    notes: contact?.notes ?? '',
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { id: contact?.id, data: { ...form, company: form.company ? Number(form.company) : null } },
      { onSuccess: (c) => onSaved?.(c) },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <TextField label={t('common.fullName')} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
      <TextField label={t('contacts.roleTitle')} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
      <SelectField
        label={t('contacts.level')}
        emptyLabel={t('contacts.levelNotSet')}
        options={CONTACT_LEVELS.map((level) => ({ value: level, label: t(`contacts.levels.${level}`) }))}
        value={form.level}
        onChange={(e) => setForm({ ...form, level: e.target.value as ContactLevel | '' })}
      />
      <SelectField
        label={t('common.company')}
        emptyLabel={t('contacts.noCompany')}
        options={(companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
        value={form.company}
        onChange={(e) => setForm({ ...form, company: e.target.value })}
      />
      <TextField label={t('common.email')} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      <TextField label={t('common.phone')} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
      <TextField label={t('common.linkedinUrl')} type="url" value={form.linkedin_url} onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })} />
      <TextAreaField className="md:col-span-2" label={t('common.notes')} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      <div className="flex items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('contacts.save')}
        </button>
        <ErrorMessage error={validationError(save.error)} />
      </div>
    </form>
  )
}

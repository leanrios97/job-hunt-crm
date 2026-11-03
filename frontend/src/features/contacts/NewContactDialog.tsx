import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../api/client'
import { contacts } from '../../api/hooks'
import type { Company, Contact } from '../../api/types'
import { Modal } from '../../components/Modal'
import { ErrorMessage, SelectField, TextField } from '../../components/ui'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Form = { full_name: string; email: string; phone: string; role: string; company: string }
const FIELDS: (keyof Form)[] = ['full_name', 'email', 'phone', 'role', 'company']

interface NewContactDialogProps {
  companies: Company[]
  /** Pre-selected company id (the application's company), or '' for none. */
  defaultCompany: string
  onCreated: (contact: Contact) => void
  onClose: () => void
}

/** Quick-create dialog for a contact. Email is required here even though the model allows it blank. */
export function NewContactDialog({ companies, defaultCompany, onCreated, onClose }: NewContactDialogProps) {
  const { t } = useTranslation()
  // The dialog shows every error inline, so it opts out of the error toast.
  const save = contacts.useSave({ meta: { errorMessage: false } })
  const [form, setForm] = useState<Form>({ full_name: '', email: '', phone: '', role: '', company: defaultCompany })
  const [clientErrors, setClientErrors] = useState<Partial<Record<keyof Form, string>>>({})

  const set = (key: keyof Form, value: string) => setForm((f) => ({ ...f, [key]: value }))

  const validate = (): Partial<Record<keyof Form, string>> => {
    const errors: Partial<Record<keyof Form, string>> = {}
    if (!form.full_name.trim()) errors.full_name = t('contacts.fullNameRequired')
    const email = form.email.trim()
    if (!email) errors.email = t('contacts.emailRequired')
    else if (!EMAIL_PATTERN.test(email)) errors.email = t('contacts.emailInvalid')
    return errors
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // The dialog is portaled out of the application <form> in the DOM, but React still
    // bubbles synthetic events through the component tree; keep the outer form from submitting.
    e.stopPropagation()
    const errors = validate()
    setClientErrors(errors)
    if (Object.keys(errors).length) return
    save.mutate(
      {
        data: {
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          role: form.role.trim(),
          company: form.company ? Number(form.company) : null,
        },
      },
      { onSuccess: onCreated },
    )
  }

  const apiErrors = fieldErrors(save.error)
  const errorFor = (key: keyof Form) => clientErrors[key] ?? apiErrors[key]
  const hasFieldApiError = FIELDS.some((key) => key in apiErrors)
  const required = (label: string) => t('contacts.requiredLabel', { label })

  return (
    <Modal title={t('contacts.new')} onClose={onClose}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        <TextField
          className="sm:col-span-2"
          label={required(t('common.fullName'))}
          required
          data-autofocus
          autoComplete="off"
          value={form.full_name}
          error={errorFor('full_name')}
          onChange={(e) => set('full_name', e.target.value)}
        />
        <TextField
          label={required(t('common.email'))}
          type="email"
          required
          autoComplete="off"
          value={form.email}
          error={errorFor('email')}
          onChange={(e) => set('email', e.target.value)}
        />
        <TextField
          label={t('common.phone')}
          type="tel"
          autoComplete="off"
          value={form.phone}
          error={errorFor('phone')}
          onChange={(e) => set('phone', e.target.value)}
        />
        <TextField label={t('contacts.roleTitle')} value={form.role} error={errorFor('role')} onChange={(e) => set('role', e.target.value)} />
        <SelectField
          label={t('common.company')}
          emptyLabel={t('contacts.noCompany')}
          options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
          value={form.company}
          error={errorFor('company')}
          onChange={(e) => set('company', e.target.value)}
        />
        {save.error && !hasFieldApiError ? (
          <div className="sm:col-span-2">
            <ErrorMessage error={save.error} />
          </div>
        ) : null}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('contacts.create')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

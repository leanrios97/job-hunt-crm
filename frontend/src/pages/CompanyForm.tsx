import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { companies } from '../api/hooks'
import type { Company } from '../api/types'
import { ErrorMessage, TextAreaField, TextField } from '../components/ui'

export function CompanyForm({ company, onSaved }: { company?: Company; onSaved?: (c: Company) => void }) {
  const { t } = useTranslation()
  const save = companies.useSave()
  const [form, setForm] = useState({
    name: company?.name ?? '',
    website: company?.website ?? '',
    industry: company?.industry ?? '',
    location: company?.location ?? '',
    notes: company?.notes ?? '',
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ id: company?.id, data: form }, { onSuccess: (c) => onSaved?.(c) })
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <TextField label={t('common.name')} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <TextField label={t('common.website')} type="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
      <TextField label={t('common.industry')} value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
      <TextField label={t('common.location')} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
      <TextAreaField className="md:col-span-2" label={t('common.notes')} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      <div className="flex items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('companies.save')}
        </button>
        {save.isSuccess && <span role="status" className="text-xs text-emerald-700">{t('common.saved')}</span>}
        <ErrorMessage error={save.error} />
      </div>
    </form>
  )
}

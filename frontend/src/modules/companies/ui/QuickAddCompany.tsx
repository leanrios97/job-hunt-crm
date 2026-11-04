import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Id } from '../../../shared/api'
import { TextField } from '../../../shared/ui'
import { companies } from '../hooks'

/** Creates a company by name without leaving the form it sits in, then hands back its id. */
export function QuickAddCompany({ onAdded }: { onAdded: (id: Id) => void }) {
  const { t } = useTranslation()
  // Every error shows under the field, so it opts out of the error toast.
  const save = companies.useSave({ meta: { silentError: true } })
  const [name, setName] = useState('')

  const add = () => {
    if (!name.trim()) return
    save.mutate(
      { data: { name: name.trim() } },
      {
        onSuccess: (company) => {
          onAdded(company.id)
          setName('')
        },
      },
    )
  }

  return (
    <div>
      <TextField label={t('applications.newCompany')} value={name} error={save.error?.message} onChange={(e) => setName(e.target.value)} />
      <button type="button" className="btn mt-1" onClick={add} disabled={!name.trim() || save.isPending}>
        {t('applications.addCompany')}
      </button>
    </div>
  )
}

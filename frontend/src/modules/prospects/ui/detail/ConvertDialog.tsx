import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Modal, TextField } from '../../../../shared/ui'
import { POSITION_TITLE_MAX_LENGTH } from '../../../applications'
import { useConvertProspect } from '../../hooks'
import type { Prospect } from '../../model/types'

/** Asks for the position title, creates the application and opens it. */
export function ConvertDialog({ prospect, onClose }: { prospect: Prospect; onClose: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const convert = useConvertProspect(prospect.id)
  const [title, setTitle] = useState('')
  const [missing, setMissing] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      setMissing(true)
      return
    }
    convert.mutate(title.trim(), { onSuccess: (application) => navigate(`/applications/${application.id}`) })
  }

  return (
    <Modal title={t('prospects.actions.convertTitle')} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-3">
        <TextField
          label={t('prospects.actions.positionTitle')}
          required
          data-autofocus
          maxLength={POSITION_TITLE_MAX_LENGTH}
          value={title}
          hint={t('prospects.actions.convertHint', { company: prospect.company_name })}
          error={missing && !title.trim() ? t('prospects.actions.positionRequired') : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={convert.isPending}>
            {convert.isPending ? t('common.saving') : t('prospects.actions.createApplication')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

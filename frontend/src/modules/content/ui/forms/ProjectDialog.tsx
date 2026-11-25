import { useState } from 'react'
import { toast } from '../../../../shared/feedback'
import { TextAreaField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import type { ContentProject } from '../../model/types'
import { FormDialog } from '../common/FormDialog'

/** Creates a project (a niche) or edits the given one. */
export function ProjectDialog({ project, onClose }: { project?: ContentProject; onClose: () => void }) {
  const t = useContentT()
  const save = content.projects.useSave()
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const errors = localizeErrors(save.error)

  const submit = () =>
    save.mutate(
      { id: project?.id, data: { name: name.trim(), description } },
      {
        onSuccess: () => {
          toast.success(translate('toasts.projectSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog title={project ? t('projects.edit') : t('projects.new')} onClose={onClose} onSubmit={submit} pending={save.isPending} errors={errors}>
      <TextField label={t('fields.name')} required data-autofocus maxLength={200} value={name} error={errors.fields.name} onChange={(e) => setName(e.target.value)} />
      <TextAreaField label={t('fields.description')} value={description} error={errors.fields.description} onChange={(e) => setDescription(e.target.value)} />
    </FormDialog>
  )
}

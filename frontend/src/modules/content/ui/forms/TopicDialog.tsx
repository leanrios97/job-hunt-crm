import { useState } from 'react'
import type { Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { TextAreaField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import type { Topic } from '../../model/types'
import { FormDialog } from '../common/FormDialog'

/** Creates a topic of the project or edits the given one. */
export function TopicDialog({ projectId, topic, onClose }: { projectId: Id; topic?: Topic; onClose: () => void }) {
  const t = useContentT()
  const save = content.topics.useSave()
  const [name, setName] = useState(topic?.name ?? '')
  const [description, setDescription] = useState(topic?.description ?? '')
  const errors = localizeErrors(save.error)

  const submit = () =>
    save.mutate(
      { id: topic?.id, data: { project: projectId, name: name.trim(), description } },
      {
        onSuccess: () => {
          toast.success(translate('toasts.topicSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog title={topic ? t('topics.edit') : t('topics.new')} onClose={onClose} onSubmit={submit} pending={save.isPending} errors={errors}>
      <TextField label={t('fields.name')} required data-autofocus maxLength={200} value={name} error={errors.fields.name} onChange={(e) => setName(e.target.value)} />
      <TextAreaField label={t('fields.description')} value={description} error={errors.fields.description} onChange={(e) => setDescription(e.target.value)} />
    </FormDialog>
  )
}

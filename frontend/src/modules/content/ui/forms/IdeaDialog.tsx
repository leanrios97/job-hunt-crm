import { useState } from 'react'
import type { Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import type { Idea } from '../../model/types'
import { FormDialog } from '../common/FormDialog'
import { useTopicOptions } from './useTopicOptions'

/** Adds an idea by hand (title, short description, optional topic) or edits the given one. */
export function IdeaDialog({ projectId, idea, onClose }: { projectId: Id; idea?: Idea; onClose: () => void }) {
  const t = useContentT()
  const save = content.ideas.useSave()
  const topics = useTopicOptions(projectId)
  const [title, setTitle] = useState(idea?.title ?? '')
  const [description, setDescription] = useState(idea?.description ?? '')
  const [topic, setTopic] = useState(idea?.topic ? String(idea.topic) : '')
  const errors = localizeErrors(save.error)

  const submit = () =>
    save.mutate(
      { id: idea?.id, data: { project: projectId, title: title.trim(), description, topic: topic ? Number(topic) : null } },
      {
        onSuccess: () => {
          toast.success(translate('toasts.ideaSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog title={idea ? t('ideas.edit') : t('ideas.new')} onClose={onClose} onSubmit={submit} pending={save.isPending} errors={errors}>
      <TextField label={t('fields.title')} required data-autofocus maxLength={300} value={title} error={errors.fields.title} onChange={(e) => setTitle(e.target.value)} />
      <TextAreaField label={t('fields.shortDescription')} value={description} error={errors.fields.description} onChange={(e) => setDescription(e.target.value)} />
      <SelectField label={t('fields.topic')} emptyLabel={t('fields.noTopic')} options={topics} value={topic} error={errors.fields.topic} onChange={(e) => setTopic(e.target.value)} />
    </FormDialog>
  )
}

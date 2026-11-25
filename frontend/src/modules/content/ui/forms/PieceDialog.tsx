import { useState } from 'react'
import type { Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import { PIECE_FORMATS, type Piece, type PieceFormat } from '../../model/types'
import { FormDialog } from '../common/FormDialog'
import { useTopicOptions } from './useTopicOptions'

/** Creates a piece of the project or edits the given one (topic, format, production date and state). */
export function PieceDialog({ projectId, piece, onClose }: { projectId: Id; piece?: Piece; onClose: () => void }) {
  const t = useContentT()
  const save = content.pieces.useSave()
  const topics = useTopicOptions(projectId)
  const [title, setTitle] = useState(piece?.title ?? '')
  const [description, setDescription] = useState(piece?.description ?? '')
  const [topic, setTopic] = useState(piece?.topic ? String(piece.topic) : '')
  const [format, setFormat] = useState<PieceFormat>(piece?.format ?? 'reel')
  const [productionDate, setProductionDate] = useState(piece?.production_date ?? '')
  const [done, setDone] = useState(piece?.production_done ?? false)
  const errors = localizeErrors(save.error)

  const submit = () =>
    save.mutate(
      {
        id: piece?.id,
        data: {
          project: projectId,
          title: title.trim(),
          description,
          topic: topic ? Number(topic) : null,
          format,
          production_date: productionDate || null,
          production_done: done,
        },
      },
      {
        onSuccess: () => {
          toast.success(translate('toasts.pieceSaved'))
          onClose()
        },
      },
    )

  return (
    <FormDialog title={piece ? t('pieces.edit') : t('pieces.new')} onClose={onClose} onSubmit={submit} pending={save.isPending} errors={errors}>
      <TextField label={t('fields.title')} required data-autofocus maxLength={300} value={title} error={errors.fields.title} onChange={(e) => setTitle(e.target.value)} />
      <TextAreaField label={t('fields.description')} value={description} error={errors.fields.description} onChange={(e) => setDescription(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t('fields.topic')} emptyLabel={t('fields.noTopic')} options={topics} value={topic} error={errors.fields.topic} onChange={(e) => setTopic(e.target.value)} />
        <SelectField label={t('fields.format')} required options={PIECE_FORMATS.map((f) => ({ value: f, label: t(`formats.${f}`) }))} value={format} error={errors.fields.format} onChange={(e) => setFormat(e.target.value as PieceFormat)} />
        <TextField label={t('fields.productionDate')} type="date" value={productionDate} error={errors.fields.production_date} onChange={(e) => setProductionDate(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
        {t('fields.produced')}
      </label>
    </FormDialog>
  )
}

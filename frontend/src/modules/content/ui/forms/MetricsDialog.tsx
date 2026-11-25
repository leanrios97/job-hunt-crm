import { useState } from 'react'
import type { Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { formatDate, todayIso } from '../../../../shared/lib'
import { Modal, TextField, useConfirm } from '../../../../shared/ui'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import { formatCount } from '../../model/format'
import { emptyMetricForm, latestSnapshot, metricFormFrom, metricPayload, snapshotForDate, type MetricForm, type MetricFormErrors } from '../../model/metrics'
import { METRIC_FIELDS, type MetricSnapshot } from '../../model/types'
import { QueryState } from '../common/QueryState'

interface MetricsDialogProps {
  variantId: Id
  /** What identifies the publication in the title, e.g. "Piece · @account". */
  label: string
  onClose: () => void
}

/** Latest metrics, history and the manual daily snapshot form of one publication. */
export function MetricsDialog({ variantId, label, onClose }: MetricsDialogProps) {
  const t = useContentT()
  const snapshots = content.metrics.useList({ variant: variantId, ordering: '-date', page_size: 200 })
  const list = snapshots.data?.results ?? []
  const save = content.metrics.useSave()
  const remove = content.metrics.useDelete()
  const { confirm, confirmDialog } = useConfirm()
  const [form, setForm] = useState<MetricForm>(() => emptyMetricForm(todayIso()))
  const [localErrors, setLocalErrors] = useState<MetricFormErrors>({})
  const serverErrors = localizeErrors(save.error)

  const latest = latestSnapshot(list)
  // One snapshot per day: saving a day that already has one edits it.
  const existing = snapshotForDate(list, form.date)

  const setField = (field: keyof MetricForm, value: string) => {
    setLocalErrors((current) => ({ ...current, [field]: undefined }))
    setForm((current) => ({ ...current, [field]: value }))
  }

  const changeDate = (date: string) => {
    const found = snapshotForDate(list, date)
    setLocalErrors({})
    setForm(found ? metricFormFrom(found) : (current) => ({ ...current, date }))
  }

  const submit = () => {
    const payload = metricPayload(variantId, form)
    if ('errors' in payload) {
      setLocalErrors(payload.errors)
      return
    }
    save.mutate(
      { id: existing?.id, data: payload },
      {
        onSuccess: () => {
          toast.success(translate('toasts.metricsSaved'))
          setForm(emptyMetricForm(todayIso()))
        },
      },
    )
  }

  const askDelete = (snapshot: MetricSnapshot) =>
    confirm({
      title: t('metrics.deleteTitle'),
      message: t('metrics.deleteMessage', { date: formatDate(snapshot.date) }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      onConfirm: () => remove.mutateAsync(snapshot.id).then(() => toast.success(translate('toasts.metricsDeleted'))),
    })

  const fieldError = (field: keyof MetricForm) => {
    const local = localErrors[field]
    if (local) return t(local === 'required' ? 'common.required' : 'metrics.invalid')
    return serverErrors.fields[field]
  }

  const dialog = (
    <Modal title={t('metrics.title', { label })} onClose={onClose}>
      <div className="space-y-4">
        <QueryState query={snapshots} isEmpty={(data) => data.results.length === 0} empty={t('metrics.empty')}>
          {() => (
            <div className="space-y-3">
              {latest && (
                <div>
                  <p className="text-sm font-medium text-slate-800">{t('metrics.latest', { date: formatDate(latest.date) })}</p>
                  <p className="text-sm text-slate-600">{METRIC_FIELDS.map((f) => `${t(`metricFields.${f}`)}: ${formatCount(latest[f])}`).join(' · ')}</p>
                </div>
              )}
              <div className="max-h-48 overflow-auto rounded-md border border-slate-200">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('fields.date')}</th>
                      {METRIC_FIELDS.map((f) => (
                        <th key={f}>{t(`metricFields.${f}`)}</th>
                      ))}
                      <th>
                        <span className="sr-only">{t('common.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.id}>
                        <td>{formatDate(s.date)}</td>
                        {METRIC_FIELDS.map((f) => (
                          <td key={f}>{formatCount(s[f])}</td>
                        ))}
                        <td className="whitespace-nowrap">
                          <button type="button" className="btn-link" aria-label={`${t('common.edit')} ${formatDate(s.date)}`} onClick={() => changeDate(s.date)}>
                            {t('common.edit')}
                          </button>{' '}
                          <button type="button" className="btn-link text-red-700" aria-label={`${t('common.delete')} ${formatDate(s.date)}`} onClick={() => void askDelete(s)}>
                            {t('common.delete')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </QueryState>

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          className="space-y-3 border-t border-slate-200 pt-3"
        >
          <h3 className="text-sm font-semibold text-slate-800">{existing ? t('metrics.editing', { date: formatDate(existing.date) }) : t('metrics.newSnapshot')}</h3>
          {serverErrors.general.length > 0 && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {serverErrors.general.map((m) => (
                <p key={m}>{m}</p>
              ))}
            </div>
          )}
          <TextField label={t('fields.date')} type="date" value={form.date} error={fieldError('date')} onChange={(e) => changeDate(e.target.value)} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {METRIC_FIELDS.map((field) => (
              <TextField
                key={field}
                label={t(`metricFields.${field}`)}
                inputMode="numeric"
                value={form[field]}
                error={fieldError(field)}
                onChange={(e) => setField(field, e.target.value)}
              />
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              {t('common.close')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={save.isPending || !snapshots.isSuccess}>
              {save.isPending ? t('common.saving') : t('metrics.save')}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  )

  // The confirmation is a sibling, not a child, so its focus trap and Escape stay its own.
  return (
    <>
      {dialog}
      {confirmDialog}
    </>
  )
}

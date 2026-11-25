import { useTranslation } from 'react-i18next'
import { ApiError } from '../../../shared/api'
import { useToast } from '../../../shared/feedback'
import { useConfirm } from '../../../shared/ui'
import { useUndoRules } from '../hooks'

/**
 * "Restore N items dismissed by rules": the way back from the exclusion rules, for every visible row
 * they dismissed. Restored rows are exempt from the rules, so the same rules never take them again.
 */
export function RestoreByRules({ count }: { count: number }) {
  const { t } = useTranslation()
  const toast = useToast()
  const undo = useUndoRules()
  const { confirm, confirmDialog } = useConfirm()
  if (count <= 0) return null

  async function restore() {
    await confirm({
      title: t('opportunities.params.restore.confirmTitle'),
      message: t('opportunities.params.restore.confirmMessage', { count }),
      confirmLabel: t('opportunities.params.restore.confirmLabel'),
      onConfirm: async () => {
        try {
          const result = await undo.mutateAsync()
          toast.success(t('opportunities.params.restore.result', { count: result.restored }))
        } catch (error) {
          const busy = error instanceof ApiError && error.status === 409
          toast.error(busy ? t('opportunities.params.busy') : error instanceof Error && error.message ? error.message : t('errors.generic'))
          throw error
        }
      },
    })
  }

  return (
    <div className="space-y-1 rounded-md bg-slate-50 p-3">
      <button type="button" className="btn" onClick={() => void restore()} disabled={undo.isPending}>
        {t('opportunities.params.restore.button', { count })}
      </button>
      <p className="text-xs text-slate-600">{t('opportunities.params.restore.help')}</p>
      {confirmDialog}
    </div>
  )
}

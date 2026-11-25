import type { UseMutationResult } from '@tanstack/react-query'
import type { Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { useConfirm } from '../../../../shared/ui'
import { useContentT } from '../../i18n'

interface DeleteTexts {
  title: string
  message: string
  /** Toast shown once the record is gone. */
  success: string
}

/**
 * Confirm-then-delete for a record. Resolves true when it was deleted (so the caller can
 * navigate away). A failed delete keeps the dialog open and the shared error toast explains why.
 */
export function useConfirmDelete(remove: UseMutationResult<void, Error, Id>) {
  const t = useContentT()
  const { confirm, confirmDialog } = useConfirm()
  const askDelete = (id: Id, texts: DeleteTexts) =>
    confirm({
      title: texts.title,
      message: texts.message,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      destructive: true,
      onConfirm: () => remove.mutateAsync(id).then(() => toast.success(texts.success)),
    })
  return { askDelete, confirmDialog }
}

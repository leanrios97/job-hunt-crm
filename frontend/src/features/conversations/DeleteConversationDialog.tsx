import { useTranslation } from 'react-i18next'
import { ApiError } from '../../shared/api'
import { useDeleteConversation } from '../../api/hooks'
import type { Conversation } from '../../api/types'
import { conversationDeleted } from '../../components/assistant/assistantEvents'
import { Modal } from '../../components/Modal'
import { ErrorMessage } from '../../components/ui'

interface Props {
  conversation: Conversation
  /** Runs once the delete succeeded, before the list refetches. */
  onDeleted?: () => void
  onClose: () => void
}

/** 409: a turn is running on the thread, so the backend refused to delete it. */
const isBusy = (error: unknown) => error instanceof ApiError && error.status === 409

export function DeleteConversationDialog({ conversation, onDeleted, onClose }: Props) {
  const { t } = useTranslation()
  const remove = useDeleteConversation(onDeleted)

  function confirm() {
    remove.mutate(conversation.thread_id, {
      onSuccess: () => {
        conversationDeleted(conversation.thread_id)
        onClose()
      },
    })
  }

  return (
    <Modal title={t('conversations.deleteTitle')} onClose={onClose}>
      <p className="text-sm text-slate-700">{t('conversations.deleteConfirm', { title: conversation.title })}</p>
      <div className="mt-3">
        <ErrorMessage error={isBusy(remove.error) ? new Error(t('conversations.deleteBusy')) : remove.error} />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose} data-autofocus>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" disabled={remove.isPending} onClick={confirm}>
          {remove.isPending ? t('conversations.deleting') : t('conversations.delete')}
        </button>
      </div>
    </Modal>
  )
}

import { useTranslation } from 'react-i18next'
import type { Conversation } from '../../api/types'
import { NoHistoryError, useOpenConversation } from './useOpenConversation'

interface Props {
  conversation: Pick<Conversation, 'thread_id' | 'title'>
  className?: string
  /** Names the conversation in the button's accessible name, for lists where "Open" repeats. */
  labelWithTitle?: boolean
}

/** Opens the conversation in the assistant; says so next to the button when it cannot. */
export function OpenConversationButton({ conversation, className = 'btn btn-primary', labelWithTitle = false }: Props) {
  const { t } = useTranslation()
  const open = useOpenConversation()
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={labelWithTitle ? `${t('conversations.open')}: ${conversation.title}` : undefined}
        disabled={open.isPending}
        onClick={() => open.mutate(conversation.thread_id)}
      >
        {open.isPending ? t('conversations.opening') : t('conversations.open')}
      </button>
      {open.isError && (
        <span role="alert" className="text-xs text-red-700">
          {t(open.error instanceof NoHistoryError ? 'conversations.noHistory' : 'conversations.openFailed')}
        </span>
      )}
    </>
  )
}

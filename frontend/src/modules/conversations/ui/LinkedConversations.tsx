import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useConversations } from '../hooks'
import type { Id } from '../../../shared/api'
import type { Conversation } from '../model/types'
import { Card, Empty } from '../../../shared/ui'
import { formatDateTime } from '../../../shared/lib/format'
import { OpenConversationButton } from './OpenConversationButton'

const SHOWN = 5

type Filter = { application: Id } | { company: Id } | { contact: Id }

/** The latest assistant conversations linked to a record, on its detail page. */
export function LinkedConversations({ filter }: { filter: Filter }) {
  const { t } = useTranslation()
  const { data } = useConversations({ ...filter, page_size: SHOWN })
  const [field, id] = Object.entries(filter)[0]
  const results = data?.results ?? []

  return (
    <Card
      title={t('conversations.linked')}
      actions={
        <Link className="btn-link text-xs" to={`/conversations?${field}=${id}`}>
          {t('conversations.viewAll')}
        </Link>
      }
    >
      {results.length ? (
        <ul className="space-y-2">
          {results.map((conversation) => (
            <LinkedItem key={conversation.thread_id} conversation={conversation} />
          ))}
        </ul>
      ) : (
        <Empty>{t('conversations.noLinked')}</Empty>
      )}
    </Card>
  )
}

function LinkedItem({ conversation }: { conversation: Conversation }) {
  return (
    <li className="flex items-center gap-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-slate-900">{conversation.title}</span>
        <time dateTime={conversation.last_message_at} className="text-xs text-slate-500">
          {formatDateTime(conversation.last_message_at)}
        </time>
      </span>
      <OpenConversationButton conversation={conversation} className="btn shrink-0" labelWithTitle />
    </li>
  )
}

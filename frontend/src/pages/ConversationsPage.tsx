import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useConversations } from '../api/hooks'
import type { Conversation } from '../api/types'
import { newConversation } from '../components/assistant/assistantEvents'
import { Empty, ErrorMessage, TableSkeleton, PageHeader, Pagination, SelectField, TextField } from '../components/ui'
import { LINK_FIELDS, type LinkField } from '../features/conversations/constants'
import { ConversationItem } from '../features/conversations/ConversationItem'
import { DeleteConversationDialog } from '../features/conversations/DeleteConversationDialog'
import { useLinkOptions } from '../features/conversations/useLinkOptions'
import { useDebounced } from '../lib/useDebounced'

/** Every assistant conversation, most recent first: start, search, filter by link, open, rename, link, delete. */
export function ConversationsPage() {
  const { t } = useTranslation()
  // Link filters live in the URL, so detail pages can link to their conversations.
  const [params, setParams] = useSearchParams()
  // ?search= prefills the search, so other pages (usage) can link to a conversation.
  const [search, setSearch] = useState(() => params.get('search') ?? '')
  const [page, setPage] = useState(1)
  const [deleting, setDeleting] = useState<Conversation | null>(null)
  const debounced = useDebounced(search)
  const options = useLinkOptions()
  const filters = Object.fromEntries(LINK_FIELDS.map((f) => [f, params.get(f) ?? ''])) as Record<LinkField, string>
  const { data, isLoading, error } = useConversations({ search: debounced, ...filters, page })
  const filtered = Boolean(debounced) || LINK_FIELDS.some((f) => filters[f])

  function setFilter(field: LinkField, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(field, value)
        else next.delete(field)
        return next
      },
      { replace: true },
    )
    setPage(1)
  }

  /** Called before the list refetches: the last row of a later page leaves that page empty. */
  function onDeleted() {
    if (page > 1 && data?.results.length === 1) setPage(page - 1)
  }

  return (
    <>
      <PageHeader
        title={t('conversations.title')}
        actions={
          <button type="button" className="btn btn-primary" onClick={newConversation}>
            {t('conversations.new')}
          </button>
        }
      />
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label={t('conversations.search')}
          type="search"
          placeholder={t('conversations.searchPlaceholder')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        {LINK_FIELDS.map((field) => (
          <SelectField
            key={field}
            label={t(`conversations.${field}`)}
            emptyLabel={t('conversations.any')}
            options={options.choices[field]}
            value={filters[field]}
            onChange={(e) => setFilter(field, e.target.value)}
          />
        ))}
      </div>
      <ErrorMessage error={error} />
      {isLoading ? (
        <div className="card">
          <TableSkeleton rows={5} columns={2} />
        </div>
      ) : !data?.results.length ? (
        <div className="card">
          <Empty>{filtered ? t('conversations.emptyFiltered') : t('conversations.empty')}</Empty>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {data.results.map((conversation) => (
              <ConversationItem key={conversation.thread_id} conversation={conversation} options={options} onDelete={setDeleting} />
            ))}
          </ul>
          {data.count > data.results.length && <Pagination page={page} count={data.count} onPage={setPage} />}
        </>
      )}
      {deleting && (
        <DeleteConversationDialog conversation={deleting} onDeleted={onDeleted} onClose={() => setDeleting(null)} />
      )}
    </>
  )
}

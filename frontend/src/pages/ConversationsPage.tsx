import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { newConversation } from '../modules/assistant'
import {
  ConversationItem,
  DeleteConversationDialog,
  LINK_FIELDS,
  useConversations,
  type Conversation,
  type LinkField,
} from '../modules/conversations'
import { useDebounced } from '../shared/lib'
import { Empty, ErrorMessage, FilterBar, TableSkeleton, PageHeader, Pagination, SelectField } from '../shared/ui'
import { useLinkOptions } from './useLinkOptions'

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
      <FilterBar
        search={{
          label: t('conversations.search'),
          placeholder: t('conversations.searchPlaceholder'),
          value: search,
          onChange: (value) => {
            setSearch(value)
            setPage(1)
          },
        }}
        chips={LINK_FIELDS.filter((field) => filters[field]).map((field) => ({
          key: field,
          label: t(`conversations.${field}`),
          value: options.choices[field].find((o) => o.value === filters[field])?.label ?? filters[field],
          onRemove: () => setFilter(field, ''),
        }))}
      >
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
      </FilterBar>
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
          <ul className="card divide-y divide-line">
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

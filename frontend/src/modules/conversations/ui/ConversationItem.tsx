import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fieldErrors } from '../../../shared/api'
import { useUpdateConversation } from '../hooks'
import type { Conversation } from '../model/types'
import { SelectField, TextField } from '../../../shared/ui'
import { formatDateTime } from '../../../shared/lib/format'
import { LINK_FIELDS, TITLE_MAX_LENGTH, type LinkField } from '../model/constants'
import { OpenConversationButton } from './OpenConversationButton'
import type { LinkOptions } from '../model/linkOptions'

type Mode = 'view' | 'rename' | 'links'

interface Props {
  conversation: Conversation
  options: LinkOptions
  onDelete: (conversation: Conversation) => void
}

/** One conversation: title, last activity and links, with open, rename, link and delete actions. */
export function ConversationItem({ conversation, options, onDelete }: Props) {
  const { t } = useTranslation()
  const titleId = useId()
  const [mode, setMode] = useState<Mode>('view')
  const renameRef = useRef<HTMLButtonElement>(null)
  const linksRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<RefObject<HTMLButtonElement | null> | null>(null)

  // Back in view mode: focus the button that started the edit, not <body>.
  useEffect(() => {
    if (mode !== 'view' || !returnFocus.current) return
    returnFocus.current.current?.focus()
    returnFocus.current = null
  }, [mode])

  const finish = () => setMode('view')
  const start = (next: Mode, from: RefObject<HTMLButtonElement | null>) => {
    returnFocus.current = from
    setMode(next)
  }

  return (
    <li aria-labelledby={titleId} className="px-4 py-3.5 sm:px-5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          {mode === 'rename' ? (
            <RenameForm conversation={conversation} onDone={finish} />
          ) : (
            <h2 id={titleId} className="text-[15px] font-semibold break-words text-ink">
              {conversation.title}
            </h2>
          )}
          <p className="mt-1 text-xs text-ink-3">
            {t('conversations.lastActivity')}: <time dateTime={conversation.last_message_at}>{formatDateTime(conversation.last_message_at)}</time>
          </p>
          <LinkChips conversation={conversation} />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <OpenConversationButton conversation={conversation} className="btn btn-primary btn-sm" />
          <button ref={renameRef} type="button" className="btn btn-sm" disabled={mode !== 'view'} onClick={() => start('rename', renameRef)}>
            {t('conversations.rename')}
          </button>
          <button ref={linksRef} type="button" className="btn btn-sm" disabled={mode !== 'view'} onClick={() => start('links', linksRef)}>
            {t('conversations.editLinks')}
          </button>
          <button type="button" className="btn btn-danger btn-sm max-sm:ml-auto" onClick={() => onDelete(conversation)}>
            {t('conversations.delete')}
          </button>
        </div>
      </div>

      {mode === 'links' && <LinksForm conversation={conversation} options={options} onDone={finish} />}
    </li>
  )
}

function LinkChips({ conversation }: { conversation: Conversation }) {
  const { t } = useTranslation()
  const chips = [
    conversation.application && { to: `/applications/${conversation.application}`, text: t('conversations.linkApplication', { label: conversation.application_label }) },
    conversation.company && { to: `/companies/${conversation.company}`, text: t('conversations.linkCompany', { label: conversation.company_name }) },
    conversation.contact && { to: `/contacts/${conversation.contact}`, text: t('conversations.linkContact', { label: conversation.contact_name }) },
  ].filter((chip) => !!chip)
  if (!chips.length) return <p className="mt-2 text-xs text-ink-3">{t('conversations.noLinks')}</p>
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {chips.map((chip) => (
        <li key={chip.to}>
          <Link to={chip.to} className="inline-flex min-h-6 items-center rounded-md bg-accent-soft px-2 py-0.5 text-xs text-accent-text hover:bg-sel">
            {chip.text}
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Escape cancels an inline edit; it stops there, so it does not also close a surrounding dialog. */
function cancelOnEscape(onCancel: () => void) {
  return (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onCancel()
  }
}

function RenameForm({ conversation, onDone }: { conversation: Conversation; onDone: () => void }) {
  const { t } = useTranslation()
  const [title, setTitle] = useState(conversation.title)
  const save = useUpdateConversation()

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    if (trimmed === conversation.title) return onDone()
    save.mutate({ threadId: conversation.thread_id, data: { title: trimmed } }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} onKeyDown={cancelOnEscape(onDone)} className="flex flex-wrap items-end gap-2">
      <TextField
        className="min-w-0 flex-1"
        label={t('conversations.titleLabel')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={TITLE_MAX_LENGTH}
        required
        autoFocus
        error={fieldErrors(save.error).title}
      />
      <button type="submit" className="btn btn-primary" disabled={save.isPending || !title.trim()}>
        {save.isPending ? t('common.saving') : t('common.save')}
      </button>
      <button type="button" className="btn" onClick={onDone}>
        {t('common.cancel')}
      </button>
    </form>
  )
}

const toValue = (id: number | null) => (id === null ? '' : String(id))
const toId = (value: string) => (value ? Number(value) : null)

function LinksForm({ conversation, options, onDone }: { conversation: Conversation; options: LinkOptions; onDone: () => void }) {
  const { t } = useTranslation()
  const [values, setValues] = useState<Record<LinkField, string>>({
    application: toValue(conversation.application),
    company: toValue(conversation.company),
    contact: toValue(conversation.contact),
  })
  const save = useUpdateConversation()
  const errors = fieldErrors(save.error)

  function change(field: LinkField, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value }
      // An application belongs to one company: the backend refuses any other.
      const company = field === 'application' && value ? options.companyOfApplication[value] : undefined
      return company ? { ...next, company } : next
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const data = { application: toId(values.application), company: toId(values.company), contact: toId(values.contact) }
    save.mutate({ threadId: conversation.thread_id, data }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} onKeyDown={cancelOnEscape(onDone)} className="mt-3">
      <fieldset className="rounded-ctl border border-line bg-bg p-3">
        <legend className="px-1 text-sm font-medium text-ink-2">{t('conversations.links')}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {LINK_FIELDS.map((field) => (
            <SelectField
              key={field}
              label={t(`conversations.${field}`)}
              emptyLabel={t('conversations.none')}
              options={options.choices[field]}
              value={values[field]}
              onChange={(e) => change(field, e.target.value)}
              error={errors[field]}
            />
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </button>
          <button type="button" className="btn" onClick={onDone}>
            {t('common.cancel')}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

import { useEffect, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import en from '../../../shared/i18n/locales/en.json'
import { onConversationDeleted, onNewConversation, onOpenConversation } from '../model/assistantEvents'
import { ATTACH_ICON, CLOSE_ICON, ChatFileChip, ChatIcon, ChatMessageItem } from './ChatParts'
import { MAX_MESSAGE_LENGTH } from '../model/limits'
import { CHAT_ACCEPT, MAX_PER_MESSAGE } from '../model/attachments'
import { useAssistantChat } from '../useAssistantChat'
import { useChatFiles } from '../useChatFiles'
import { usePageContext } from '../usePageContext'

// The character counter turns amber from here on.
const COUNTER_FROM = MAX_MESSAGE_LENGTH * 0.9

// The locale file is the source of truth for which tools have a status message.
type ToolStatus = keyof typeof en.assistant.status
const isToolStatus = (tool: string): tool is ToolStatus => Object.hasOwn(en.assistant.status, tool)

const CHAT_ICON = 'M4 5h16v11H8l-4 4zM8 9.5h8M8 12.5h5'
// Two diagonal arrows pointing out (expand) or in (collapse).
const EXPAND_ICON = 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7'
const COLLAPSE_ICON = 'M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// A side drawer: it only exists while open, so it never covers the page when closed.
const COMPACT_CLASSES =
  'z-40 inset-x-0 bottom-0 h-[85dvh] rounded-t-panel border-t sm:inset-x-auto sm:top-0 sm:right-0 sm:h-auto sm:w-[min(400px,100vw)] sm:rounded-none sm:border-t-0 sm:border-l'
// Full screen on phones, a centered dialog above the sidebar (z-50) from `sm` up.
const EXPANDED_CLASSES =
  'z-70 inset-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[80dvh] sm:w-[calc(100vw-2rem)] sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel sm:border'

/** Chat with the CRM assistant: a top-bar button and the side drawer it opens, mounted once in the Layout. */
export function AssistantBubble() {
  const { t } = useTranslation()
  const context = usePageContext()
  const { threadId, messages, pending, activeTool, send, reset, load } = useAssistantChat()
  const files = useChatFiles()
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState('')
  const panelId = useId()
  const titleId = useId()
  const inputId = useId()
  const hintId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  // A saved conversation opened from another page: show it expanded, ready to continue.
  const discardFiles = files.discard
  useEffect(
    () =>
      onOpenConversation(({ threadId, messages: history }) => {
        discardFiles()
        load(threadId, history)
        setOpen(true)
        setExpanded(true)
        // When the panel was already open the effect above does not run again.
        inputRef.current?.focus()
      }),
    [discardFiles, load],
  )
  // "New conversation" on the conversations page: open on a fresh thread.
  useEffect(
    () =>
      onNewConversation(() => {
        discardFiles()
        reset()
        setOpen(true)
        inputRef.current?.focus()
      }),
    [discardFiles, reset],
  )
  // Deleted from the conversations page while shown here: its thread is gone, start afresh.
  useEffect(
    () =>
      onConversationDeleted((deleted) => {
        if (deleted !== threadId) return
        discardFiles()
        reset()
      }),
    [discardFiles, reset, threadId],
  )

  // Keep the latest message in view while the reply streams in.
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages, open, expanded])

  // The expanded dialog is modal: the page behind it does not scroll.
  useEffect(() => {
    if (!expanded) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [expanded])

  function close() {
    setOpen(false)
    setExpanded(false)
    toggleRef.current?.focus()
  }

  function onPanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      // Expanded: back to the compact panel, the chat stays open.
      if (expanded) setExpanded(false)
      else close()
      return
    }
    if (!expanded || event.key !== 'Tab' || !panelRef.current) return
    // Trap focus inside the modal dialog.
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const tooLong = draft.length > MAX_MESSAGE_LENGTH
  const nearLimit = draft.length >= COUNTER_FROM
  const counterColor = tooLong ? 'text-red-700' : nearLimit ? 'text-amber-700' : 'text-slate-500'
  const canSend = !pending && !files.uploading && !tooLong && (Boolean(draft.trim()) || files.ready.length > 0)

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSend) return
    void send(draft, context, files.ready)
    setDraft('')
    files.clear()
  }

  function startNewConversation() {
    files.discard()
    reset()
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    files.add(Array.from(event.target.files ?? []))
    // The same file can be picked again after removing it.
    event.target.value = ''
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = Array.from(event.clipboardData.files)
    if (!pasted.length) return
    event.preventDefault()
    files.add(pasted)
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    files.add(Array.from(event.dataTransfer.files))
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  const statusText = (tool: string) => t(isToolStatus(tool) ? `assistant.status.${tool}` : 'assistant.status.default')
  const lastReply = messages.at(-1)
  const status = !pending ? '' : activeTool ? statusText(activeTool) : lastReply?.text ? '' : t('assistant.thinking')

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        aria-label={t('assistant.title')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (open ? close() : setOpen(true))}
        className={`btn btn-quiet px-2.5 print:hidden ${open ? 'bg-surface-2' : ''}`}
      >
        <ChatIcon d={CHAT_ICON} />
        <span aria-hidden="true" className="max-md:hidden">
          {t('assistant.title')}
        </span>
      </button>

      {open && expanded && (
        <div
          data-testid="assistant-backdrop"
          aria-hidden="true"
          onMouseDown={(event) => {
            // Keep the browser from moving focus to <body>; the input takes it instead.
            event.preventDefault()
            setExpanded(false)
            inputRef.current?.focus()
          }}
          className="fixed inset-0 z-60 bg-slate-900/60 print:hidden"
        />
      )}

      {open && (
        // Compact: non-modal, the page stays usable next to it, Escape closes it.
        // Expanded: the same element (no remount) becomes a modal; Escape collapses it.
        <section
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal={expanded || undefined}
          aria-labelledby={titleId}
          onKeyDown={onPanelKeyDown}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDrop}
          className={`fixed flex flex-col border-line-strong bg-surface shadow-pop print:hidden ${expanded ? EXPANDED_CLASSES : COMPACT_CLASSES}`}
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
            <h2 id={titleId} className="text-[17px] font-bold text-ink">
              {t('assistant.title')}
            </h2>
            <button type="button" className="btn-link ml-auto min-h-8 px-1" onClick={startNewConversation}>
              {t('assistant.newConversation')}
            </button>
            <button
              type="button"
              aria-label={t(expanded ? 'assistant.collapse' : 'assistant.expand')}
              onClick={() => setExpanded((value) => !value)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <ChatIcon d={expanded ? COLLAPSE_ICON : EXPAND_ICON} />
            </button>
            <button
              type="button"
              aria-label={t('assistant.close')}
              onClick={close}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <ChatIcon d={CLOSE_ICON} />
            </button>
          </header>

          <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-3">
            {messages.length === 0 ? (
              <p className="text-slate-500">{t('assistant.empty')}</p>
            ) : (
              <ol className="space-y-3">
                {messages.map((message) => (
                  <ChatMessageItem key={message.id} message={message} />
                ))}
              </ol>
            )}
          </div>

          <p role="status" className="min-h-6 shrink-0 px-3 text-xs text-slate-500">
            {status}
          </p>

          <form onSubmit={submit} className="shrink-0 border-t border-slate-200 p-3">
            {files.files.length > 0 && (
              <ul className="mb-2 space-y-1">
                {files.files.map((file) => (
                  <ChatFileChip key={file.key} file={file} onRemove={() => files.remove(file.key)} />
                ))}
              </ul>
            )}
            {files.tooMany && (
              <p className="mb-2 text-xs text-red-700">{t('assistant.fileErrors.count', { max: MAX_PER_MESSAGE })}</p>
            )}
            <label htmlFor={inputId} className="field-label">
              {t('assistant.messageLabel')}
            </label>
            <textarea
              ref={inputRef}
              id={inputId}
              rows={2}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKeyDown}
              onPaste={onPaste}
              placeholder={t('assistant.placeholder')}
              aria-invalid={tooLong || undefined}
              aria-describedby={hintId}
              className="input min-h-0! resize-none"
            />
            <div className="mt-2 flex items-center gap-2">
              <label className="shrink-0 cursor-pointer rounded-md p-1.5 text-slate-600 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-sky-600">
                <ChatIcon d={ATTACH_ICON} />
                <input type="file" multiple accept={CHAT_ACCEPT} aria-label={t('assistant.attach')} className="sr-only" onChange={onPick} />
              </label>
              <p id={hintId} className="text-xs text-slate-500">
                {t('assistant.hint')}
                <span className={`ml-1 font-medium ${counterColor}`}>
                  {t('assistant.charCount', { count: draft.length, max: MAX_MESSAGE_LENGTH })}
                </span>
                {tooLong && <span className="sr-only" role="status">{t('assistant.tooLong')}</span>}
              </p>
              <button type="submit" className="btn btn-primary ml-auto" disabled={!canSend}>
                {t('assistant.send')}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  )
}

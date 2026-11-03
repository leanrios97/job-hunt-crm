import { useEffect, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import en from '../../shared/i18n/locales/en.json'
import { onConversationDeleted, onNewConversation, onOpenConversation } from './assistantEvents'
import { AssistantMarkdown } from './AssistantMarkdown'
import { CHAT_ACCEPT, MAX_PER_MESSAGE } from './attachments'
import { isErrorCode } from './errors'
import { useAssistantChat, type ChatMessage } from './useAssistantChat'
import { useChatFiles, type ChatFile } from './useChatFiles'
import { usePageContext } from './usePageContext'

// Keep in sync with assistant/views.py MAX_MESSAGE_LENGTH (a backend test compares them).
export const MAX_MESSAGE_LENGTH = 4000
// The character counter appears from here on.
const COUNTER_FROM = MAX_MESSAGE_LENGTH * 0.9

// The locale file is the source of truth for which tools have a status message.
type ToolStatus = keyof typeof en.assistant.status
const isToolStatus = (tool: string): tool is ToolStatus => Object.hasOwn(en.assistant.status, tool)

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const CHAT_ICON = 'M4 5h16v11H8l-4 4zM8 9.5h8M8 12.5h5'
const CLOSE_ICON = 'M6 6l12 12M18 6 6 18'
// Two diagonal arrows pointing out (expand) or in (collapse).
const EXPAND_ICON = 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7'
const COLLAPSE_ICON = 'M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5'
const ATTACH_ICON = 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17a1.7 1.7 0 0 1-2.4-2.4l7.7-7.6'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const COMPACT_CLASSES =
  'z-40 inset-x-0 bottom-0 h-[85dvh] border-t sm:inset-x-auto sm:right-4 sm:bottom-20 sm:h-[min(36rem,calc(100dvh-7rem))] sm:w-96 sm:rounded-lg sm:border'
// Full screen on phones, a centered dialog above the sidebar (z-50) from `sm` up.
const EXPANDED_CLASSES =
  'z-70 inset-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[80dvh] sm:w-[calc(100vw-2rem)] sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg sm:border'

/** Floating chat with the CRM assistant, mounted once in the Layout. */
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

  const canSend = !pending && !files.uploading && (Boolean(draft.trim()) || files.ready.length > 0)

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
        className={`fixed right-4 bottom-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-sky-700 text-white shadow-lg hover:bg-sky-800 print:hidden ${open ? 'max-sm:hidden' : ''}`}
      >
        <Icon d={open ? CLOSE_ICON : CHAT_ICON} />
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
          className={`fixed flex flex-col border-slate-200 bg-white shadow-xl print:hidden ${expanded ? EXPANDED_CLASSES : COMPACT_CLASSES}`}
        >
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 px-3">
            <h2 id={titleId} className="font-semibold text-slate-800">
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
              <Icon d={expanded ? COLLAPSE_ICON : EXPAND_ICON} />
            </button>
            <button
              type="button"
              aria-label={t('assistant.close')}
              onClick={close}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Icon d={CLOSE_ICON} />
            </button>
          </header>

          <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-3">
            {messages.length === 0 ? (
              <p className="text-slate-500">{t('assistant.empty')}</p>
            ) : (
              <ol className="space-y-3">
                {messages.map((message) => (
                  <MessageItem key={message.id} message={message} />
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
                  <FileChip key={file.key} file={file} onRemove={() => files.remove(file.key)} />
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
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder={t('assistant.placeholder')}
              aria-describedby={hintId}
              className="input min-h-0! resize-none"
            />
            <div className="mt-2 flex items-center gap-2">
              <label className="shrink-0 cursor-pointer rounded-md p-1.5 text-slate-600 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-sky-600">
                <Icon d={ATTACH_ICON} />
                <input type="file" multiple accept={CHAT_ACCEPT} aria-label={t('assistant.attach')} className="sr-only" onChange={onPick} />
              </label>
              <p id={hintId} className="text-xs text-slate-500">
                {t('assistant.hint')}
                {draft.length >= COUNTER_FROM && (
                  <span className="ml-1 font-medium text-amber-700">
                    {t('assistant.charCount', { count: draft.length, max: MAX_MESSAGE_LENGTH })}
                  </span>
                )}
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

function FileChip({ file, onRemove }: { file: ChatFile; onRemove: () => void }) {
  const { t } = useTranslation()
  const { problem } = file
  return (
    <li className="flex items-center gap-2 rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
      <span className="min-w-0 flex-1 truncate">{file.name}</span>
      {problem && (
        <span className="text-red-700">
          {t(`assistant.fileErrors.${problem.code}`, problem.code === 'size' ? { maxMb: problem.maxMb } : undefined)}
        </span>
      )}
      {!file.attachment && !problem && <span>{t('assistant.uploading')}</span>}
      <button
        type="button"
        aria-label={t('assistant.removeFile', { name: file.name })}
        onClick={onRemove}
        className="shrink-0 rounded p-0.5 hover:bg-slate-200"
      >
        <Icon d={CLOSE_ICON} />
      </button>
    </li>
  )
}

function MessageItem({ message }: { message: ChatMessage }) {
  const { t } = useTranslation()
  const isUser = message.role === 'user'
  const error = message.error
  return (
    <li className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <span className="sr-only">{isUser ? t('assistant.you') : t('assistant.title')}:</span>
      {message.attachments?.map((attachment) => (
        <span key={attachment.id} className="mb-1 max-w-[85%] truncate rounded-md bg-sky-100 px-2 py-1 text-xs text-sky-900">
          {attachment.name}
        </span>
      ))}
      {message.text &&
        (isUser ? (
          <p className="max-w-[85%] rounded-lg bg-sky-700 px-3 py-2 whitespace-pre-wrap text-white">{message.text}</p>
        ) : (
          <div className="max-w-[85%] min-w-0 rounded-lg bg-slate-100 px-3 py-2 break-words text-slate-900">
            <AssistantMarkdown text={message.text} />
          </div>
        ))}
      {error && (
        <p className="mt-1 max-w-[85%] text-xs text-red-700">
          {t(isErrorCode(error) ? `assistant.errors.${error}` : 'assistant.errors.default')}
        </p>
      )}
    </li>
  )
}

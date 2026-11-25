import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import en from '../../../shared/i18n/locales/en.json'
import { ErrorMessage } from '../../../shared/ui'
import { ATTACH_ICON, CHAT_ACCEPT, ChatFileChip, ChatIcon, ChatMessageItem, MAX_MESSAGE_LENGTH, MAX_PER_MESSAGE, useChatFiles } from '../../assistant'
import { useInterviewChat } from '../useInterviewChat'

// The locale file is the source of truth for which tools have a status message.
type ToolStatus = keyof typeof en.interview.chat.status
const isToolStatus = (tool: string): tool is ToolStatus => Object.hasOwn(en.interview.chat.status, tool)

/** The interview conversation: transcript, streaming reply, tool status and the answer box. */
export function InterviewChat({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const { messages, loading, loadError, pending, activeTool, send, stop } = useInterviewChat(sessionId)
  const files = useChatFiles()
  const [draft, setDraft] = useState('')
  const titleId = useId()
  const inputId = useId()
  const hintId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Keep the latest message in view while the reply streams in.
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages])

  // Files picked but never sent are deleted from the server when leaving the session.
  const discardFiles = files.discard
  useEffect(() => discardFiles, [discardFiles])

  const tooLong = draft.length > MAX_MESSAGE_LENGTH
  const canSend = !pending && !files.uploading && !tooLong && (Boolean(draft.trim()) || files.ready.length > 0)

  function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSend) return
    void send(draft, files.ready)
    setDraft('')
    files.clear()
  }

  function stopReply() {
    stop()
    // The Stop button disappears; keep the keyboard user in the answer box.
    inputRef.current?.focus()
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    files.add(Array.from(event.target.files ?? []))
    event.target.value = ''
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  const lastReply = messages.at(-1)
  const status = !pending
    ? ''
    : activeTool
      ? t(isToolStatus(activeTool) ? `interview.chat.status.${activeTool}` : 'interview.chat.status.default')
      : lastReply?.text
        ? ''
        : t('interview.chat.thinking')

  return (
    <section aria-labelledby={titleId} className="card flex min-h-[28rem] flex-col lg:h-[calc(100dvh-14rem)]">
      <h2 id={titleId} className="card-title">
        {t('interview.chat.label')}
      </h2>
      {/* role=log is a polite live region: new messages and the streamed reply are announced. */}
      <div
        ref={listRef}
        role="log"
        aria-labelledby={titleId}
        aria-busy={pending}
        className="flex-1 overflow-y-auto px-4 py-3"
      >
        {loadError ? (
          <ErrorMessage error={loadError} />
        ) : loading ? null : messages.length === 0 ? (
          <p className="text-slate-500">{t('interview.chat.empty')}</p>
        ) : (
          <ol className="space-y-3">
            {messages.map((message) => (
              <ChatMessageItem key={message.id} message={message} assistantLabel={t('interview.chat.interviewer')} />
            ))}
          </ol>
        )}
      </div>

      <p role="status" className="min-h-6 shrink-0 px-4 text-xs text-slate-500">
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
        {files.tooMany && <p className="mb-2 text-xs text-red-700">{t('assistant.fileErrors.count', { max: MAX_PER_MESSAGE })}</p>}
        <label htmlFor={inputId} className="field-label">
          {t('interview.chat.messageLabel')}
        </label>
        <textarea
          ref={inputRef}
          id={inputId}
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder={t('interview.chat.placeholder')}
          aria-invalid={tooLong || undefined}
          aria-describedby={hintId}
          className="input min-h-0! resize-none"
        />
        <div className="mt-2 flex items-center gap-2">
          <label className="shrink-0 cursor-pointer rounded-md p-1.5 text-slate-600 focus-within:ring-2 focus-within:ring-sky-600 hover:bg-slate-100">
            <ChatIcon d={ATTACH_ICON} />
            <input type="file" multiple accept={CHAT_ACCEPT} aria-label={t('interview.chat.attach')} className="sr-only" onChange={onPick} />
          </label>
          <p id={hintId} className="text-xs text-slate-500">
            {t('interview.chat.hint')}
            {tooLong && <span className="ml-1 text-red-700">{t('assistant.tooLong')}</span>}
          </p>
          {pending ? (
            <button type="button" className="btn btn-danger ml-auto" onClick={stopReply}>
              {t('interview.chat.stop')}
            </button>
          ) : (
            <button type="submit" className="btn btn-primary ml-auto" disabled={!canSend}>
              {t('interview.chat.send')}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

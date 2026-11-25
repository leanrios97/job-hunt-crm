import { useTranslation } from 'react-i18next'
import { AssistantMarkdown } from './AssistantMarkdown'
import { isErrorCode } from '../model/errors'
import type { ChatMessage } from '../useAssistantChat'
import type { ChatFile } from '../useChatFiles'

// Pieces of a chat UI shared by the assistant bubble and the profile interview.

export const CLOSE_ICON = 'M6 6l12 12M18 6 6 18'
export const ATTACH_ICON = 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17a1.7 1.7 0 0 1-2.4-2.4l7.7-7.6'

export function ChatIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export function ChatFileChip({ file, onRemove }: { file: ChatFile; onRemove: () => void }) {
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
        <ChatIcon d={CLOSE_ICON} />
      </button>
    </li>
  )
}

export function ChatMessageItem({ message, assistantLabel }: { message: ChatMessage; assistantLabel?: string }) {
  const { t } = useTranslation()
  const isUser = message.role === 'user'
  const error = message.error
  return (
    <li className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <span className="sr-only">{isUser ? t('assistant.you') : (assistantLabel ?? t('assistant.title'))}:</span>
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

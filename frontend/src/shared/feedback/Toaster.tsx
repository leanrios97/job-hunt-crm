import { useTranslation } from 'react-i18next'
import { toastStore, type Toast } from './toastStore'
import { useToasts } from './useToast'

const TONES: Record<Toast['kind'], string> = {
  // Inverted surface (ink on bg) like the design; the left bar marks the kind, the text says it.
  success: 'border-l-[var(--s-offer)]',
  info: 'border-l-[var(--accent)]',
  error: 'border-l-[var(--danger)]',
}

function ToastItem({ toast }: { toast: Toast }) {
  const { t } = useTranslation()
  return (
    <li
      data-toast={toast.kind}
      // Motion only when the user allows it (prefers-reduced-motion disables it).
      className={`pointer-events-auto flex items-start gap-3 rounded-xl border-l-4 border-transparent bg-ink px-4 py-3 text-sm text-bg shadow-pop motion-safe:animate-[toast-in_150ms_ease-out] ${TONES[toast.kind]}`}
    >
      <p className="min-w-0 flex-1 break-words">
        {toast.message}
        {toast.count > 1 && (
          <span className="ml-1.5 rounded bg-bg/20 px-1 text-xs font-semibold tabular-nums">
            <span aria-hidden="true">×{toast.count}</span>
            <span className="sr-only">{t('toasts.repeated', { count: toast.count })}</span>
          </span>
        )}
      </p>
      <button
        type="button"
        aria-label={t('toasts.dismiss')}
        onClick={() => toastStore.dismiss(toast.id)}
        className="-mr-1 shrink-0 rounded p-0.5 opacity-70 hover:opacity-100 focus-visible:opacity-100"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </li>
  )
}

/**
 * Renders the toast stack bottom-right. Two live regions stay mounted (even empty) so
 * assistive tech announces successes politely and errors assertively.
 */
export function Toaster() {
  const toasts = useToasts()
  const polite = toasts.filter((t) => t.kind !== 'error')
  const assertive = toasts.filter((t) => t.kind === 'error')
  return (
    <div
      data-testid="toaster"
      className="pointer-events-none fixed bottom-6 left-1/2 z-80 flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2"
    >
      <ul role="status" aria-live="polite" className="flex flex-col gap-2">
        {polite.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </ul>
      <ul role="alert" aria-live="assertive" className="flex flex-col gap-2">
        {assertive.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </ul>
    </div>
  )
}

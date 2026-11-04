import { useTranslation } from 'react-i18next'
import { toastStore, type Toast } from './toastStore'
import { useToasts } from './useToast'

const TONES: Record<Toast['kind'], string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-sky-200 bg-sky-50 text-sky-900',
  error: 'border-red-200 bg-red-50 text-red-900',
}

function ToastItem({ toast }: { toast: Toast }) {
  const { t } = useTranslation()
  return (
    <li
      data-toast={toast.kind}
      // Motion only when the user allows it (prefers-reduced-motion disables it).
      className={`pointer-events-auto flex items-start gap-3 rounded-md border px-3 py-2 text-sm shadow-lg motion-safe:animate-[toast-in_150ms_ease-out] ${TONES[toast.kind]}`}
    >
      <p className="min-w-0 flex-1 break-words">
        {toast.message}
        {toast.count > 1 && (
          <span className="ml-1.5 rounded bg-white/60 px-1 text-xs font-semibold tabular-nums">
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
      className="pointer-events-none fixed right-4 bottom-4 z-70 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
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

import type { ReactNode } from 'react'

/**
 * A page or list that is empty as a whole: what is missing, why it matters, and the one
 * action that fills it (the page then hides its duplicate header action). For a short note
 * inside a section that already shows its add control, use Empty.
 */
export function EmptyState({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      {icon && (
        <div aria-hidden="true" className="mb-3 flex size-12 items-center justify-center rounded-full bg-sky-50 text-sky-700">
          {icon}
        </div>
      )}
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {children && <p className="mt-1 max-w-md text-sm text-slate-600">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

import type { ReactNode } from 'react'
import { Link } from 'react-router'

export function PageHeader({
  title,
  actions,
  back,
  lede,
}: {
  title: ReactNode
  actions?: ReactNode
  back?: { to: string; label: string }
  /** One line under the title: the state of the page (counts, last run). */
  lede?: ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-x-5 gap-y-3">
      <div className="min-w-0">
        {back && (
          <Link to={back.to} className="btn-link mb-1 inline-block text-[13.5px]">
            ← {back.label}
          </Link>
        )}
        <h1 className="page-title">{title}</h1>
        {lede && <div className="mt-1.5 max-w-[72ch] text-[14.5px] text-ink-2">{lede}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 sm:ml-auto">{actions}</div>}
    </div>
  )
}

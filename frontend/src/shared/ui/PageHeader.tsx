import type { ReactNode } from 'react'
import { Link } from 'react-router'

export function PageHeader({ title, actions, back }: { title: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && (
          <Link to={back.to} className="btn-link text-xs">
            ← {back.label}
          </Link>
        )}
        <h1 className="page-title">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

import type { ReactNode } from 'react'

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <div className="card-title flex items-center justify-between gap-2">
          <h2>{title}</h2>
          {actions}
        </div>
      )}
      {/* A collapsed card passes no children: no empty padded body under its title. */}
      {children != null && children !== false && <div className="p-4">{children}</div>}
    </section>
  )
}

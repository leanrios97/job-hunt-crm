import { useId, type ReactNode } from 'react'

/** A card that is also a named region, so it can be found by its title. */
export function Section({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className={`card ${className}`}>
      <div className="card-title">
        <h2 id={headingId}>{title}</h2>
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

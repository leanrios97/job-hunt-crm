import { useEffect, useState } from 'react'

export interface NavSection {
  id: string
  label: string
  count?: number
}

/**
 * Sticky index of the profile sections: a column beside the content on wide screens, a
 * horizontal strip under the top bar on narrow ones. Marks the section in view.
 */
export function SectionNav({ label, sections }: { label: string; sections: NavSection[] }) {
  const [active, setActive] = useState(sections[0]?.id)
  const ids = sections.map((s) => s.id).join(' ')

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const visible = new Map<string, boolean>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting)
        const first = ids.split(' ').find((id) => visible.get(id))
        if (first) setActive(first)
      },
      // A section counts as "in view" while it crosses the upper part of the viewport.
      { rootMargin: '-64px 0px -55% 0px' },
    )
    for (const id of ids.split(' ')) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [ids])

  return (
    <nav aria-label={label} className="sticky top-12 z-20 -mx-4 border-b border-line bg-bg/95 px-4 backdrop-blur-sm lg:top-16 lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:backdrop-blur-none">
      <ul className="flex gap-1 overflow-x-auto py-2 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:py-0">
        {sections.map((s) => {
          const current = s.id === active
          return (
            <li key={s.id} className="shrink-0">
              <a
                href={`#${s.id}`}
                aria-current={current ? 'location' : undefined}
                onClick={() => setActive(s.id)}
                className={`flex min-h-8 items-center justify-between gap-3 rounded-md px-3 text-sm whitespace-nowrap ${
                  current ? 'bg-surface font-semibold text-accent-text shadow-xs ring-1 ring-line lg:bg-accent-soft lg:shadow-none lg:ring-0' : 'text-ink-2 hover:bg-surface hover:text-ink lg:hover:bg-surface-2'
                }`}
              >
                {s.label}
                {s.count !== undefined && <span className="text-xs font-normal text-ink-3 tabular-nums">{s.count}</span>}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

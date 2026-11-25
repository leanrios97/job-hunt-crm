import { useId, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

interface SectionCardProps {
  /** Anchor id for the section index. */
  id: string
  title: string
  count: number
  /** A reorder of this section is being saved. */
  saving?: boolean
  actions?: ReactNode
  /** The heading takes the focus when the element a dialog returned to is gone. */
  headingRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}

/** A profile section: a landmark named by its title, with the count, save status and actions. */
export function SectionCard({ id, title, count, saving, actions, headingRef, children }: SectionCardProps) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <section id={id} aria-labelledby={titleId} className="card scroll-mt-28 lg:scroll-mt-20">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h2 ref={headingRef} tabIndex={-1} className="flex items-baseline gap-2 text-base font-semibold text-slate-900 focus:outline-none">
          <span id={titleId}>{title}</span>
          <span className="text-xs font-medium text-slate-500 tabular-nums">{count}</span>
        </h2>
        <div className="flex items-center gap-3">
          <span role="status" className="text-xs text-slate-500">
            {saving ? t('profile.savingOrder') : ''}
          </span>
          {actions}
        </div>
      </header>
      {children}
    </section>
  )
}

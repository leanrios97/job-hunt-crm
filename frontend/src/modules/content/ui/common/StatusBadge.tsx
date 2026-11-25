import { useContentT } from '../../i18n'
import type { IdeaStatus, VariantStatus } from '../../model/types'

const TONES: Record<IdeaStatus | VariantStatus, string> = {
  proposed: 'bg-slate-100 text-slate-700',
  accepted: 'bg-sky-100 text-sky-800',
  discarded: 'bg-slate-200 text-slate-600',
  converted: 'bg-emerald-100 text-emerald-800',
  draft: 'bg-slate-100 text-slate-700',
  scheduled: 'bg-amber-100 text-amber-800',
  published: 'bg-emerald-100 text-emerald-800',
}

/** A status pill: the text is the status itself, never colour alone. */
export function StatusBadge({ kind, status }: { kind: 'idea' | 'variant'; status: IdeaStatus | VariantStatus }) {
  const t = useContentT()
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[status]}`}>{t(`${kind}Statuses.${status}`)}</span>
}

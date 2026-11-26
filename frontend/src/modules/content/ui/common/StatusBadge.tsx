import { useContentT } from '../../i18n'
import type { IdeaStatus, VariantStatus } from '../../model/types'

const TONES: Record<IdeaStatus | VariantStatus, string> = {
  proposed: 'bg-surface-2 text-ink-2',
  accepted: 'bg-sel text-accent-text',
  discarded: 'bg-line text-ink-2',
  converted: 'bg-s-offer/15 text-s-offer',
  draft: 'bg-surface-2 text-ink-2',
  scheduled: 'bg-attn-soft text-attn',
  published: 'bg-s-offer/15 text-s-offer',
}

/** A status pill: the text is the status itself, never colour alone. */
export function StatusBadge({ kind, status }: { kind: 'idea' | 'variant'; status: IdeaStatus | VariantStatus }) {
  const t = useContentT()
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[status]}`}>{t(`${kind}Statuses.${status}`)}</span>
}

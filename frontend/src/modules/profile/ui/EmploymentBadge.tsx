import { useTranslation } from 'react-i18next'
import type { Experience } from '../model/types'

const TONE: Record<Experience['employment_type'], string> = {
  employee: 'bg-bg text-ink-2 ring-line',
  freelance: 'bg-attn-soft text-attn ring-attn/30',
}

/** Small pill telling whether an experience was a job or freelance work. */
export function EmploymentBadge({ type }: { type: Experience['employment_type'] }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${TONE[type]}`}>
      {t(`profile.employmentTypes.${type}`)}
    </span>
  )
}

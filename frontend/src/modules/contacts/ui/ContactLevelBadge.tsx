import { useTranslation } from 'react-i18next'
import { statusTone, type StatusColor } from '../../catalogs'
import type { ContactLevel } from '../model/types'

// One tone per level, from the shared status palette.
const LEVEL_COLORS: Record<ContactLevel, StatusColor> = {
  founder: 'violet',
  c_level: 'indigo',
  eng_leader: 'sky',
  tech_lead: 'teal',
  recruiter: 'amber',
  other: 'slate',
}

/** The contact's decision-making level as a pill; nothing when it is not set. */
export function ContactLevelBadge({ level }: { level: ContactLevel | '' }) {
  const { t } = useTranslation()
  if (!level) return null
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone(LEVEL_COLORS[level])}`}>
      {t(`contacts.levels.${level}`)}
    </span>
  )
}

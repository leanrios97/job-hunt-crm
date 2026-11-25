import { useTranslation } from 'react-i18next'
import { sourceTone } from '../model/sourceTones'
import { sourceLabel } from '../model/sources'

/** The source of an opportunity as a colored label: shared by the cards and the grid. */
export function SourceBadge({ source }: { source: string }) {
  const { i18n } = useTranslation()
  return (
    <span
      data-source={source}
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ${sourceTone(source).badge}`}
    >
      {sourceLabel(source, i18n.resolvedLanguage)}
    </span>
  )
}

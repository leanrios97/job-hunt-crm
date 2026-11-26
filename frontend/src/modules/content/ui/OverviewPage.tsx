import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { formatDate, todayIso } from '../../../shared/lib'
import { PageHeader } from '../../../shared/ui'
import { useRoadmap } from '../hooks'
import { useContentT } from '../i18n'
import { shiftWeek, weekParam } from '../model/week'
import type { WizardKind } from '../model/publication'
import { ContentBoard } from './board/ContentBoard'
import { ExportCsvButton } from './common/ExportCsvButton'
import { QueryState } from './common/QueryState'
import { PublicationButtons } from './forms/PublicationButtons'
import { PublicationWizard } from './forms/PublicationWizard'

/** Weekly content board across all projects: one column per real state, moved by drag and drop. */
export function OverviewPage() {
  const t = useContentT()
  const [params, setParams] = useSearchParams()
  const week = weekParam(params.get('week'))
  const roadmap = useRoadmap(week)
  const [wizard, setWizard] = useState<WizardKind | null>(null)

  const goTo = (next: string | undefined) => setParams(next ? { week: next } : {}, { replace: true })
  // Shift from the week on screen: the URL's, else the one the API resolved, else today's.
  const base = week ?? roadmap.data?.week_start ?? todayIso()

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        actions={
          <>
            <PublicationButtons onOpen={setWizard} />
            <ExportCsvButton />
          </>
        }
      />

      <nav aria-label={t('overview.weekNav')} className="mb-4 flex flex-wrap items-center gap-3">
        <div className="seg-ctl">
          <button type="button" onClick={() => goTo(shiftWeek(base, -1))}>
            {t('overview.previousWeek')}
          </button>
          <button type="button" aria-pressed={!week} onClick={() => goTo(undefined)}>
            {t('overview.thisWeek')}
          </button>
          <button type="button" onClick={() => goTo(shiftWeek(base, 1))}>
            {t('overview.nextWeek')}
          </button>
        </div>
        {roadmap.data && (
          <p className="num text-sm font-semibold text-ink-2">
            {t('overview.range', { from: formatDate(roadmap.data.week_start), to: formatDate(roadmap.data.week_end) })}
          </p>
        )}
      </nav>

      <QueryState query={roadmap}>{(data) => <ContentBoard roadmap={data} />}</QueryState>
      {wizard && <PublicationWizard kind={wizard} onClose={() => setWizard(null)} />}
    </>
  )
}

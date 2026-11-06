import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useApplyOpportunity, useOpportunityStatus } from '../hooks'
import { availableActions, type OpportunityAction } from '../model/actions'
import type { ApplyResult, Opportunity } from '../model/types'
import { DismissDialog } from './DismissDialog'

export interface AnalysisControl {
  pending: boolean
  /** An analysis is already shown: the button re-runs it. */
  done: boolean
  run: () => void
}

interface ActionsProps {
  opportunity: Opportunity
  analysis: AnalysisControl
  onApplied: (result: ApplyResult) => void
}

/** The buttons of a card: what its status allows (model/actions.ts), in a fixed order. */
export function OpportunityActions({ opportunity: o, analysis, onApplied }: ActionsProps) {
  const { t } = useTranslation()
  const [dismissing, setDismissing] = useState(false)
  const save = useOpportunityStatus('save')
  const restore = useOpportunityStatus('restore')
  const apply = useApplyOpportunity()
  const busy = save.isPending || restore.isPending || apply.isPending

  async function applyNow() {
    onApplied(await apply.mutateAsync(o.id))
  }

  function render(action: OpportunityAction) {
    switch (action) {
      case 'apply':
        return (
          <button key={action} type="button" className="btn btn-primary" disabled={busy} onClick={() => void applyNow().catch(() => undefined)}>
            {t('opportunities.actions.apply')}
          </button>
        )
      case 'save':
        return (
          <button key={action} type="button" className="btn" disabled={busy} onClick={() => save.mutate({ id: o.id })}>
            {t('opportunities.actions.save')}
          </button>
        )
      case 'dismiss':
        return (
          <button key={action} type="button" className="btn" disabled={busy} onClick={() => setDismissing(true)}>
            {t('opportunities.actions.dismiss')}
          </button>
        )
      case 'restore':
        return (
          <button key={action} type="button" className="btn" disabled={busy} onClick={() => restore.mutate({ id: o.id })}>
            {t('opportunities.actions.restore')}
          </button>
        )
      case 'viewApplication':
        return (
          <Link key={action} className="btn" to={`/applications/${o.application}`}>
            {t('opportunities.card.viewApplication')}
          </Link>
        )
      case 'analyze':
        return (
          <button key={action} type="button" className="btn" disabled={analysis.pending} onClick={analysis.run}>
            {analysis.pending
              ? t('opportunities.actions.analyzing')
              : analysis.done
                ? t('opportunities.actions.reanalyze')
                : t('opportunities.actions.analyze')}
          </button>
        )
    }
  }

  return (
    <>
      {availableActions(o.status, o.application !== null).map(render)}
      {dismissing && <DismissDialog opportunity={o} onClose={() => setDismissing(false)} />}
    </>
  )
}

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useApplyOpportunity, useOpportunityStatus } from '../hooks'
import { availableActions, type OpportunityAction } from '../model/actions'
import type { ApplyResult, Opportunity } from '../model/types'
import { DismissDialog } from './DismissDialog'
import { useTriageHandler } from './triageContext'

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
  /** The card is the inbox's selected one: the triage keys (P, G, D, A) run these actions. */
  triage?: boolean
}

/** The buttons of a card: what its status allows (model/actions.ts), in a fixed order. */
export function OpportunityActions({ opportunity: o, analysis, onApplied, triage = false }: ActionsProps) {
  const { t } = useTranslation()
  const [dismissing, setDismissing] = useState(false)
  const save = useOpportunityStatus('save')
  const restore = useOpportunityStatus('restore')
  const apply = useApplyOpportunity()
  const busy = save.isPending || restore.isPending || apply.isPending

  async function applyNow() {
    onApplied(await apply.mutateAsync(o.id))
  }

  const actions = availableActions(o.status, o.application !== null)
  // A key only does what the card offers right now, exactly like its button would.
  useTriageHandler((action) => {
    if (!actions.includes(action) || dismissing) return
    if (action === 'apply' && !busy) void applyNow().catch(() => undefined)
    else if (action === 'save' && !busy) save.mutate({ id: o.id })
    else if (action === 'dismiss' && !busy) setDismissing(true)
    else if (action === 'analyze' && !analysis.pending) analysis.run()
  }, triage)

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
      {actions.map(render)}
      {dismissing && <DismissDialog opportunity={o} onClose={() => setDismissing(false)} />}
    </>
  )
}

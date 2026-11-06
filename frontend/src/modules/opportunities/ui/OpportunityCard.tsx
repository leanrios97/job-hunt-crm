import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ApiError } from '../../../shared/api'
import { safeHref } from '../../../shared/lib'
import { formatSalaryRange } from '../../applications'
import { choiceLabel } from '../../catalogs'
import { useAnalyzeOpportunity, useApplyOpportunity, useOpportunityStatus } from '../hooks'
import { formatAiCost, reasonText, relativeTime } from '../model/describe'
import { scoreLevel, type ScoreLevel, type ScoreThresholds } from '../model/score'
import type { ApplyResult, Opportunity, OpportunitySummary } from '../model/types'
import { DismissDialog } from './DismissDialog'

const SCORE_TONES: Record<ScoreLevel, string> = {
  high: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
  medium: 'bg-amber-50 text-amber-900 ring-amber-200',
  low: 'bg-slate-100 text-slate-700 ring-slate-200',
}

function ScoreBadge({ score, label, thresholds }: { score: number; label: string; thresholds?: ScoreThresholds }) {
  const level = scoreLevel(score, thresholds)
  return (
    <span data-level={level} className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-sm font-semibold ring-1 ${SCORE_TONES[level]}`}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{score}</span>
    </span>
  )
}

interface CardProps {
  opportunity: Opportunity
  ai?: OpportunitySummary['ai']
  /** From the summary; the model's defaults until it loads. */
  thresholds?: ScoreThresholds
  onApplied: (result: ApplyResult) => void
}

/** One posting of the inbox: what it offers, why it matches, and what to do with it. */
export function OpportunityCard({ opportunity: o, ai, thresholds, onApplied }: CardProps) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const headingId = useId()
  const descriptionId = useId()
  const [showDescription, setShowDescription] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const save = useOpportunityStatus('save')
  const restore = useOpportunityStatus('restore')
  const apply = useApplyOpportunity()
  const analyze = useAnalyzeOpportunity()
  const busy = save.isPending || restore.isPending || apply.isPending
  // The analysis just returned shows at once, before the list refetches.
  const analyzed = analyze.data?.id === o.id && analyze.data.ai_analyzed_at ? analyze.data : o
  // Applied, but the application was deleted since: it can be restored or applied again.
  const lostApplication = o.status === 'applied' && o.application === null
  // The backend only stores http(s) URLs; this guards the href anyway.
  const postingHref = safeHref(o.url)

  const salary = formatSalaryRange(o, lng) ?? t('opportunities.card.noSalary')
  const where = o.location || (o.work_mode === 'remote' ? t('opportunities.card.remoteAnywhere') : '')
  const facts = [
    o.work_mode && choiceLabel('work_mode', o.work_mode, undefined, lng),
    where,
    o.seniority && choiceLabel('seniority', o.seniority, undefined, lng),
    o.published_at && t('opportunities.card.published', { when: relativeTime(o.published_at, undefined, lng) }),
    o.applications_count !== null && t('opportunities.card.applicants', { count: o.applications_count }),
  ].filter(Boolean) as string[]

  async function applyNow() {
    const updated = await apply.mutateAsync(o.id)
    onApplied(updated)
  }

  return (
    <article aria-labelledby={headingId} className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={headingId} className="text-base font-semibold text-slate-900">
            {o.title}
          </h3>
          <p className="text-sm text-slate-600">{o.company_name}</p>
        </div>
        <ScoreBadge score={o.score} thresholds={thresholds} label={t('opportunities.card.score', { score: o.score })} />
      </div>

      <p className="mt-2 text-sm font-medium text-slate-800">{salary}</p>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>

      {o.reasons.length > 0 && (
        <div className="mt-3">
          <h4 className="sr-only">{t('opportunities.card.reasons')}</h4>
          <ul className="flex flex-wrap gap-1.5">
            {o.reasons.map((reason) => (
              <li key={reason.code} className="rounded bg-sky-50 px-2 py-0.5 text-xs text-sky-900 ring-1 ring-sky-100">
                {reasonText(reason, lng)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {o.tags.length > 0 && <p className="mt-2 text-xs text-slate-500">{o.tags.join(' · ')}</p>}
      {o.status === 'dismissed' && o.dismiss_reason && (
        <p className="mt-2 text-xs text-slate-600 italic">{t('opportunities.card.dismissedBecause', { reason: o.dismiss_reason })}</p>
      )}
      {lostApplication && <p className="mt-2 text-xs text-amber-800">{t('opportunities.card.applicationDeleted')}</p>}

      {analyzed.ai_analyzed_at && <AnalysisResult opportunity={analyzed} ai={ai} />}
      {analyze.error && <AnalysisError error={analyze.error} ai={ai} />}

      {showDescription && (
        <p id={descriptionId} className="mt-3 max-h-96 overflow-y-auto rounded border border-slate-100 bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">
          {o.description}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(o.status === 'new' || o.status === 'saved' || lostApplication) && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void applyNow().catch(() => undefined)}>
            {t('opportunities.actions.apply')}
          </button>
        )}
        {(o.status === 'new' || o.status === 'dismissed') && (
          <button type="button" className="btn" disabled={busy} onClick={() => save.mutate({ id: o.id })}>
            {t('opportunities.actions.save')}
          </button>
        )}
        {(o.status === 'new' || o.status === 'saved') && (
          <button type="button" className="btn" disabled={busy} onClick={() => setDismissing(true)}>
            {t('opportunities.actions.dismiss')}
          </button>
        )}
        {(o.status === 'saved' || o.status === 'dismissed' || lostApplication) && (
          <button type="button" className="btn" disabled={busy} onClick={() => restore.mutate({ id: o.id })}>
            {t('opportunities.actions.restore')}
          </button>
        )}
        {o.status === 'applied' && o.application !== null && (
          <Link className="btn" to={`/applications/${o.application}`}>
            {t('opportunities.card.viewApplication')}
          </Link>
        )}
        {o.status !== 'dismissed' && (
          <button type="button" className="btn" disabled={analyze.isPending} onClick={() => analyze.mutate(o.id)}>
            {analyze.isPending
              ? t('opportunities.actions.analyzing')
              : analyzed.ai_analyzed_at
                ? t('opportunities.actions.reanalyze')
                : t('opportunities.actions.analyze')}
          </button>
        )}
        <span className="ml-auto flex items-center gap-3 text-sm">
          <button
            type="button"
            className="btn-link"
            aria-expanded={showDescription}
            aria-controls={showDescription ? descriptionId : undefined}
            onClick={() => setShowDescription((v) => !v)}
          >
            {showDescription ? t('opportunities.card.hideDescription') : t('opportunities.card.showDescription')}
          </button>
          {postingHref && (
            <a
              className="btn-link"
              href={postingHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('opportunities.card.openPostingLabel', { title: o.title })}
            >
              {t('opportunities.card.openPosting')}
            </a>
          )}
        </span>
      </div>
      {ai && !analyzed.ai_analyzed_at && o.status !== 'dismissed' && (
        <p className="mt-2 text-xs text-slate-500">
          {t('opportunities.ai.costHint', {
            model: ai.model,
            cap: formatAiCost(ai.daily_cap_usd, lng),
            spent: formatAiCost(ai.spent_today_usd, lng),
          })}
        </p>
      )}

      {dismissing && <DismissDialog opportunity={o} onClose={() => setDismissing(false)} />}
    </article>
  )
}

function AnalysisResult({ opportunity: o, ai }: { opportunity: Opportunity; ai?: OpportunitySummary['ai'] }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  return (
    <section aria-label={t('opportunities.ai.title')} className="mt-3 rounded-md border border-violet-200 bg-violet-50 p-3 text-sm">
      <p className="font-medium text-violet-950">{t('opportunities.ai.score', { score: o.ai_score })}</p>
      {o.ai_summary && <p className="mt-1 text-slate-800">{o.ai_summary}</p>}
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <AnalysisList title={t('opportunities.ai.strengths')} items={o.ai_strengths} />
        <AnalysisList title={t('opportunities.ai.gaps')} items={o.ai_gaps} />
      </div>
      {o.ai_cost_usd !== null && (
        <p className="mt-2 text-xs text-slate-600">
          {t('opportunities.ai.costNote', {
            cost: formatAiCost(o.ai_cost_usd, lng),
            model: o.ai_model,
            cap: ai ? formatAiCost(ai.daily_cap_usd, lng) : '—',
          })}
        </p>
      )}
    </section>
  )
}

function AnalysisList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">{title}</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-800">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

function AnalysisError({ error, ai }: { error: Error; ai?: OpportunitySummary['ai'] }) {
  const { t, i18n } = useTranslation()
  const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined
  let message = t('opportunities.ai.failed')
  if (code === 'daily_cap_reached') message = t('opportunities.ai.capReached', { cap: formatAiCost(ai?.daily_cap_usd ?? 0, i18n.resolvedLanguage) })
  else if (code === 'analysis_in_progress') message = t('opportunities.ai.inProgress')
  else if (code === 'not_configured') message = t('opportunities.ai.notConfigured')
  return (
    <p role="alert" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {message}
    </p>
  )
}

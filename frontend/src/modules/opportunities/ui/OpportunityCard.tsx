import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../../shared/api'
import { safeHref } from '../../../shared/lib'
import { formatSalaryRange } from '../../applications'
import { useAnalyzeOpportunity } from '../hooks'
import { buildFacts, formatAiCost, reasonText } from '../model/describe'
import { englishBadgeText } from '../model/english'
import { contactChip, postExcerpt, postTitle, type ContactChip } from '../model/post'
import { dismissCategoryLabel, failedFiltersText } from '../model/dismissals'
import { dismissReasonLabel, ruleDismissDetail } from '../model/rules'
import { scoreLevel, type ScoreLevel, type ScoreThresholds } from '../model/score'
import { sourceLabel } from '../model/sources'
import type { ApplyResult, Opportunity, OpportunitySummary } from '../model/types'
import { OpportunityActions } from './OpportunityActions'
import { sourceTone } from '../model/sourceTones'
import { SourceBadge } from './SourceBadge'

const SCORE_TONES: Record<ScoreLevel, string> = {
  high: 'bg-s-offer/15 text-s-offer ring-s-offer/45',
  medium: 'bg-attn-soft text-attn ring-attn/30',
  low: 'bg-surface-2 text-ink-2 ring-line',
}

export function ScoreBadge({ score, label, thresholds }: { score: number; label: string; thresholds?: ScoreThresholds }) {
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
  /** Shown as the inbox's selected opportunity: its actions answer the triage keys. */
  triage?: boolean
  /**
   * Opened under its own list row (narrow screens): the row already shows the title, company,
   * score, salary and reasons, so the card keeps the title for screen readers only and skips the rest.
   */
  inline?: boolean
}

/** One posting of the inbox: what it offers, why it matches, and what to do with it. */
export function OpportunityCard({ opportunity: o, ai, thresholds, onApplied, triage = false, inline = false }: CardProps) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const headingId = useId()
  const descriptionId = useId()
  const postTextId = useId()
  const [showDescription, setShowDescription] = useState(false)
  const [showFullPost, setShowFullPost] = useState(false)
  const analyze = useAnalyzeOpportunity()
  // The analysis just returned shows at once, before the list refetches.
  const analyzed = analyze.data?.id === o.id && analyze.data.ai_analyzed_at ? analyze.data : o
  // Applied, but the application was deleted since: it can be restored or applied again.
  const lostApplication = o.status === 'applied' && o.application === null
  // The backend only stores http(s) URLs; this guards the href anyway.
  const postingHref = safeHref(o.url)
  // A LinkedIn post: its text is the description, written by a stranger, so it is only ever text.
  const isPost = o.kind === 'post'
  const title = isPost ? postTitle(o) : o.title
  const excerpt = isPost ? postExcerpt(o.description) : null
  const contact = isPost ? contactChip(o) : null
  const authorHref = safeHref(o.author_url)
  const salary = formatSalaryRange(o, lng) ?? t('opportunities.card.noSalary')
  // The English the posting REQUIRES, as text (never colour alone); nothing when it asks for none.
  const english = englishBadgeText(o.english_level, lng)
  // Dismissed by an exclusion rule: the clause (or phrase, or company) that decided it, as plain text.
  const ruleDetail = o.status === 'dismissed' ? ruleDismissDetail(o, lng) : null
  // Dismissed by the preference filters: which ones failed, and what the posting had.
  const failedFilters = o.status === 'dismissed' ? failedFiltersText(o.dismiss_filters, lng) : null

  return (
    <article aria-labelledby={headingId} className={`card border-l-4 p-4 ${sourceTone(o.source).border}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={headingId} className={inline ? 'sr-only' : 'text-base font-semibold text-ink'}>
            {title}
          </h3>
          {!inline && (!isPost || o.company_name) && <p className="text-sm text-ink-2">{o.company_name}</p>}
          <p className={inline ? undefined : 'mt-1'}>
            <SourceBadge source={o.source} />
          </p>
        </div>
        {!inline && <ScoreBadge score={o.score} thresholds={thresholds} label={t('opportunities.card.score', { score: o.score })} />}
      </div>

      {!inline && <p className="mt-2 text-sm font-medium text-ink">{salary}</p>}
      {english && (
        <p className="mt-1">
          <span className="inline-flex items-center rounded bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-ink-2 ring-1 ring-line-strong">
            <span className="sr-only">{t('opportunities.english.badge.prefix')}</span>
            <span>{english}</span>
          </span>
        </p>
      )}
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
        {buildFacts(o, undefined, lng).map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>

      {isPost && (
        <div className="mt-3 space-y-1 text-sm">
          {o.author_name && (
            <p className="text-ink">
              <span className="sr-only">{t('opportunities.card.author')}: </span>
              {authorHref ? (
                <a className="btn-link font-medium" href={authorHref} target="_blank" rel="noopener noreferrer">
                  {o.author_name}
                </a>
              ) : (
                <span className="font-medium">{o.author_name}</span>
              )}
            </p>
          )}
          {o.author_headline && <p className="text-xs text-ink-2">{o.author_headline}</p>}
          {contact && <ContactChipView chip={contact} />}
          {excerpt && (
            <>
              <p id={postTextId} data-testid="post-text" className="rounded border border-line bg-bg p-3 whitespace-pre-line text-ink-2">
                {showFullPost ? o.description : excerpt.text}
              </p>
              {excerpt.truncated && (
                <button type="button" className="btn-link text-sm" aria-expanded={showFullPost} aria-controls={postTextId} onClick={() => setShowFullPost((v) => !v)}>
                  {showFullPost ? t('opportunities.card.showLess') : t('opportunities.card.showMore')}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {!inline && o.reasons.length > 0 && (
        <div className="mt-3">
          <h4 className="sr-only">{t('opportunities.card.reasons')}</h4>
          <ul className="flex flex-wrap gap-1.5">
            {o.reasons.map((reason) => (
              <li key={reason.code} className="rounded bg-accent-soft px-2 py-0.5 text-xs text-accent-text ring-1 ring-sel">
                {reasonText(reason, lng)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {o.tags.length > 0 && <p className="mt-2 text-xs text-ink-3">{o.tags.join(' · ')}</p>}
      {o.status === 'dismissed' && o.dismiss_category && (
        <p className="mt-2 text-xs font-medium text-ink-2">
          {t('opportunities.card.dismissedCategory', { category: dismissCategoryLabel(o.dismiss_category, lng) })}
        </p>
      )}
      {failedFilters && <p className="mt-1 text-xs text-ink-2">{failedFilters}</p>}
      {o.status === 'dismissed' && o.dismiss_reason && (
        <p className="mt-2 text-xs text-ink-2 italic">
          {ruleDetail
            ? t('opportunities.card.dismissedByRule', { rule: ruleDetail.rule, evidence: ruleDetail.evidence })
            : t('opportunities.card.dismissedBecause', { reason: dismissReasonLabel(o.dismiss_reason, lng) })}
        </p>
      )}
      {lostApplication && <p className="mt-2 text-xs text-attn">{t('opportunities.card.applicationDeleted')}</p>}

      {analyzed.ai_analyzed_at && <AnalysisResult opportunity={analyzed} ai={ai} />}
      {analyze.error && <AnalysisError error={analyze.error} ai={ai} />}

      {showDescription && (
        <p id={descriptionId} className="mt-3 max-h-96 overflow-y-auto rounded border border-line bg-bg p-3 text-sm whitespace-pre-line text-ink-2">
          {o.description}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <OpportunityActions
          opportunity={o}
          analysis={{ pending: analyze.isPending, done: Boolean(analyzed.ai_analyzed_at), run: () => analyze.mutate(o.id) }}
          onApplied={onApplied}
          triage={triage}
        />
        <span className="ml-auto flex items-center gap-3 text-sm">
          {!isPost && (
            <button
              type="button"
              className="btn-link"
              aria-expanded={showDescription}
              aria-controls={showDescription ? descriptionId : undefined}
              onClick={() => setShowDescription((v) => !v)}
            >
              {showDescription ? t('opportunities.card.hideDescription') : t('opportunities.card.showDescription')}
            </button>
          )}
          {postingHref && (
            <a
              className="btn-link"
              href={postingHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={
                isPost
                  ? t('opportunities.card.openPostLabel', { title })
                  : t('opportunities.card.openPostingLabel', { title: o.title, source: sourceLabel(o.source, lng) })
              }
            >
              {isPost ? t('opportunities.card.openPost') : t('opportunities.card.openPosting')}
            </a>
          )}
        </span>
      </div>
    </article>
  )
}

/** How to reach the poster: a link only for values already validated by `contactChip`. */
function ContactChipView({ chip }: { chip: ContactChip }) {
  const { t } = useTranslation()
  const label = chip.kind === 'email' ? t('opportunities.card.contact.email', { value: chip.value, interpolation: { escapeValue: false } }) : t(`opportunities.card.contact.${chip.kind}`)
  const tone = 'inline-flex items-center rounded bg-s-offer/10 px-2 py-0.5 text-xs text-s-offer ring-1 ring-s-offer/30'
  return (
    <p>
      <span className="sr-only">{t('opportunities.card.contactLabel')}: </span>
      {'href' in chip && chip.href ? (
        <a className={`${tone} hover:bg-s-offer/15`} href={chip.href} {...(chip.kind === 'email' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
          {label}
        </a>
      ) : (
        <span className={tone}>{label}</span>
      )}
    </p>
  )
}

function AnalysisResult({ opportunity: o, ai }: { opportunity: Opportunity; ai?: OpportunitySummary['ai'] }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  return (
    <section aria-label={t('opportunities.ai.title')} className="mt-3 rounded-ctl border border-accent/30 bg-accent-soft p-3 text-sm">
      <p className="font-semibold text-accent-text">{t('opportunities.ai.score', { score: o.ai_score })}</p>
      {o.ai_summary && <p className="mt-1 text-ink">{o.ai_summary}</p>}
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <AnalysisList title={t('opportunities.ai.strengths')} items={o.ai_strengths} />
        <AnalysisList title={t('opportunities.ai.gaps')} items={o.ai_gaps} />
      </div>
      {o.ai_cost_usd !== null && (
        <p className="mt-2 text-xs text-ink-2">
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
      <h4 className="text-xs font-semibold tracking-wide text-ink-2 uppercase">{title}</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

export function AnalysisError({ error, ai }: { error: Error; ai?: OpportunitySummary['ai'] }) {
  const { t, i18n } = useTranslation()
  const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined
  let message = t('opportunities.ai.failed')
  if (code === 'daily_cap_reached') message = t('opportunities.ai.capReached', { cap: formatAiCost(ai?.daily_cap_usd ?? 0, i18n.resolvedLanguage) })
  else if (code === 'analysis_in_progress') message = t('opportunities.ai.inProgress')
  else if (code === 'not_configured') message = t('opportunities.ai.notConfigured')
  return (
    <p role="alert" className="mt-3 rounded-md border border-attn/30 bg-attn-soft px-3 py-2 text-sm text-attn">
      {message}
    </p>
  )
}

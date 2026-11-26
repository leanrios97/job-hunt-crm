import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMediaQuery } from '../../../shared/lib'
import { formatSalaryRange } from '../../applications'
import { buildFacts, reasonText } from '../model/describe'
import { postTitle } from '../model/post'
import { clampScore, scoreLevel, type ScoreThresholds } from '../model/score'
import { moveSelection, triageCommand } from '../model/triage'
import type { ApplyResult, Opportunity, OpportunitySummary } from '../model/types'
import { OpportunityCard } from './OpportunityCard'
import { TriageContext, type TriageHandler, type TriageSlot } from './triageContext'

/**
 * Wide enough for the list and the detail side by side. Keep in sync with the
 * `@media (max-width: 1199px)` rule for `.triage` in styles/screens.css.
 */
export const TRIAGE_WIDE_QUERY = '(min-width: 1200px)'

interface TriageListProps {
  items: Opportunity[]
  /** Total rows behind the filters (all pages). */
  count: number
  ai?: OpportunitySummary['ai']
  thresholds?: ScoreThresholds
  onApplied: (result: ApplyResult) => void
  /** Shown above the rows, next to the keyboard legend (e.g. the AI cost note). */
  note?: ReactNode
  /** New rows are loading (the old ones stay on screen): the action keys wait for them. */
  busy?: boolean
}

function Row({
  opportunity: o,
  selected,
  thresholds,
  onSelect,
  children,
}: {
  opportunity: Opportunity
  selected: boolean
  thresholds?: ScoreThresholds
  onSelect: () => void
  children?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const ref = useRef<HTMLLIElement>(null)
  const title = o.kind === 'post' ? postTitle(o) : o.title
  const salary = o.kind === 'post' ? null : (formatSalaryRange(o, lng) ?? t('opportunities.card.noSalary'))
  const level = scoreLevel(o.score, thresholds)

  // Keep the selected row in view while moving with the keyboard.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])

  return (
    <li ref={ref} className="opp" aria-current={selected ? 'true' : undefined} data-level={level}>
      <div className="opp-row">
        <div className="score" role="img" aria-label={t('opportunities.triage.score', { score: o.score })}>
          <b className="num">{o.score}</b>
          <span className="meter" aria-hidden="true">
            <i style={{ width: `${clampScore(o.score)}%` }} />
          </span>
        </div>
        <div className="min-w-0">
          <button type="button" className="opp-title" onClick={onSelect}>
            {title}
          </button>
          <div className="opp-meta">
            {o.company_name && <span className="font-medium text-ink">{o.company_name}</span>}
            {salary && <span>{salary}</span>}
            {buildFacts(o, undefined, lng)
              .slice(0, 3)
              .map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
            {o.ai_analyzed_at && <span className="ai-tag">{t('opportunities.ai.title')}</span>}
          </div>
          {o.reasons.length > 0 && (
            // Not a nested list: the rows stay the only list items of the inbox list.
            <p className="reasons">
              <span className="sr-only">{t('opportunities.card.reasons')}: </span>
              {o.reasons.map((reason) => (
                <span key={reason.code}>{reasonText(reason, lng)}</span>
              ))}
            </p>
          )}
        </div>
      </div>
      {children}
    </li>
  )
}

/**
 * Triage layout of the inbox: a dense list to scan and a detail pane for the selected row.
 * J/K move, P/G/D/A act on the selected one (the same actions as its buttons).
 */
export function TriageList({ items, count, ai, thresholds, onApplied, note, busy = false }: TriageListProps) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState(0)
  const handler = useRef<TriageHandler | null>(null)
  const slot = useMemo<TriageSlot>(
    () => ({
      register(next) {
        handler.current = next
        return () => {
          if (handler.current === next) handler.current = null
        }
      },
    }),
    [],
  )
  // Wide screens show the detail beside the list; narrow ones open it under the selected row.
  const wide = useMediaQuery(TRIAGE_WIDE_QUERY, true)
  // A row that left the list (applied, saved, dismissed) hands the selection to the next one.
  const index = Math.min(selected, Math.max(0, items.length - 1))
  const current = items[index]

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const command = triageCommand(event)
      if (!command) return
      event.preventDefault()
      if (command === 'next' || command === 'prev') setSelected((i) => moveSelection(Math.min(i, items.length - 1), command, items.length))
      // While the next page or filter loads, the selected row is about to disappear: no actions.
      else if (!busy) handler.current?.(command)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [items.length, busy])

  const detail = current && (
    <OpportunityCard key={current.id} opportunity={current} ai={ai} thresholds={thresholds} onApplied={onApplied} triage inline={!wide} />
  )

  return (
    <TriageContext.Provider value={slot}>
      <div className="triage">
        <section className="list-panel" aria-label={t('opportunities.card.listLabel')}>
          <div className="list-head">
            <span>{t('opportunities.triage.showing', { shown: items.length, count })}</span>
            <div className="keys" role="group" aria-label={t('opportunities.triage.keys')}>
              <span>
                <kbd>J</kbd>
                <kbd>K</kbd> {t('opportunities.triage.move')}
              </span>
              <span>
                <kbd>P</kbd> {t('opportunities.triage.apply')}
              </span>
              <span>
                <kbd>G</kbd> {t('opportunities.triage.save')}
              </span>
              <span>
                <kbd>D</kbd> {t('opportunities.triage.dismiss')}
              </span>
              <span>
                <kbd>A</kbd> {t('opportunities.triage.analyze')}
              </span>
            </div>
            {note && <p className="list-note">{note}</p>}
          </div>
          <ul className="opps" aria-label={t('opportunities.card.listLabel')}>
            {items.map((o, i) => (
              <Row key={o.id} opportunity={o} selected={i === index} thresholds={thresholds} onSelect={() => setSelected(i)}>
                {!wide && i === index && <div className="opp-inline">{detail}</div>}
              </Row>
            ))}
          </ul>
        </section>
        {wide && (
          <aside className="detail" aria-label={t('opportunities.triage.detail')}>
            {detail}
          </aside>
        )}
      </div>
    </TriageContext.Provider>
  )
}

import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatAiCost, relativeTime, runStatus } from '../model/describe'
import { ruleLabel } from '../model/rules'
import { sourceLabel } from '../model/sources'
import { available, RULE_CODES, SOURCES, type EffectivePreferences, type SourceKey, type SourceStatus, type Unavailable } from '../model/types'
import { UnavailableNotice } from './UnavailableNotice'

/** A read-only gauge: the bar is decorative, the numbers are in `valueText` (and visible beside it). */
function Meter({ label, value, max, valueText }: { label: string; value: number; max: number; valueText: string }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const full = percent >= 100
  return (
    <div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <div className={`h-full ${full ? 'bg-red-600' : 'bg-sky-700'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="space-y-2">
      <h4 id={id} className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
        {title}
      </h4>
      {children}
    </div>
  )
}

const pill = 'inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1'

/** The limits the server enforces (budget, caps, schedule, per-source status, credential flags): never editable. */
export function LimitsSection({ effective }: { effective: EffectivePreferences }) {
  const limits = available(effective.limits)
  const sources = available(effective.sources)
  const credentials = available(effective.credentials)
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {limits ? <BudgetBlocks limits={limits} /> : <UnavailableNotice />}
      <SourcesBlock sources={sources} />
      <CredentialsBlock credentials={credentials} />
    </div>
  )
}

function BudgetBlocks({ limits }: { limits: Exclude<EffectivePreferences['limits'], Unavailable> }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const money = (usd: number) => formatAiCost(usd, lng)
  const itemSources = Object.keys(limits.apify.items) as (keyof typeof limits.apify.items)[]
  const spend = t('opportunities.params.limits.apify.spend', { spent: money(limits.apify.month_spend_usd), budget: money(limits.apify.monthly_budget_usd) })
  const aiSpend = t('opportunities.params.limits.ai.spend', { spent: money(limits.ai.spent_today_usd), cap: money(limits.ai.daily_cap_usd) })
  const { timeouts } = limits
  const estimated = limits.apify.estimated_cost_per_month_usd

  return (
    <>
      <Block title={t('opportunities.params.limits.apify.title')}>
        <Meter label={t('opportunities.params.limits.apify.bar')} value={limits.apify.month_spend_usd} max={limits.apify.monthly_budget_usd} valueText={spend} />
        <p className="text-sm text-slate-800">{spend}</p>
        <p className="text-xs text-slate-500">
          {t('opportunities.params.limits.apify.pricing', { job: money(limits.apify.price_per_job_usd), post: money(limits.apify.price_per_post_usd) })}
        </p>
        {estimated !== undefined && <p className="text-xs text-slate-500">{t('opportunities.params.limits.apify.estimated', { amount: money(estimated) })}</p>}
        {!limits.apify.posts_source_enabled && <p className="text-xs text-amber-800">{t('opportunities.params.limits.apify.postsOff')}</p>}
      </Block>

      <Block title={t('opportunities.params.limits.items.title')}>
        {itemSources.map((source) => {
          const { used, cap } = limits.apify.items[source]
          const text = t('opportunities.params.limits.items.row', { source: sourceLabel(source, lng), used, cap })
          return (
            <div key={source} className="space-y-1">
              <Meter label={t('opportunities.params.limits.items.bar', { source: sourceLabel(source, lng) })} value={used} max={cap} valueText={text} />
              <p className="text-sm text-slate-800">{text}</p>
            </div>
          )
        })}
      </Block>

      <Block title={t('opportunities.params.limits.ai.title')}>
        <Meter label={t('opportunities.params.limits.ai.bar')} value={limits.ai.spent_today_usd} max={limits.ai.daily_cap_usd} valueText={aiSpend} />
        <p className="text-sm text-slate-800">{aiSpend}</p>
        <p className="text-xs text-slate-500">{t('opportunities.params.limits.ai.model', { model: limits.ai.model })}</p>
        <p className="text-xs text-slate-500">{t('opportunities.params.limits.ai.perRun', { count: limits.ai.posts_max_analyses_per_run })}</p>
      </Block>

      <Block title={t('opportunities.params.limits.schedule.title')}>
        <ul className="space-y-1 text-sm text-slate-800">
          <li>{t('opportunities.params.limits.schedule.interval', { hours: limits.fetch_interval_hours })}</li>
          <li>{t('opportunities.params.limits.schedule.cooldown', { minutes: limits.manual_cooldown_minutes })}</li>
          <li>{t('opportunities.params.limits.schedule.backoff', { minutes: limits.failure_backoff_minutes })}</li>
          <li className="text-xs text-slate-500">
            {t('opportunities.params.limits.schedule.timeouts', {
              run: timeouts.run_timeout_seconds,
              scheduled: timeouts.scheduled_timeout_seconds,
              keyword: timeouts.keyword_timeout_seconds,
              manual: timeouts.manual_budget_seconds,
            })}
          </li>
        </ul>
      </Block>
    </>
  )
}

function SourcesBlock({ sources }: { sources?: Record<SourceKey, SourceStatus> }) {
  const { t } = useTranslation()
  return (
    <Block title={t('opportunities.params.limits.sources.title')}>
      {sources ? (
        <ul className="space-y-2">
          {SOURCES.filter((source) => sources[source]).map((source) => (
            <SourceRow key={source} source={source} status={sources[source]} />
          ))}
        </ul>
      ) : (
        <UnavailableNotice />
      )}
    </Block>
  )
}

function CredentialsBlock({ credentials }: { credentials?: { apify_token_configured: boolean; anthropic_key_configured: boolean } }) {
  const { t } = useTranslation()
  return (
    <Block title={t('opportunities.params.limits.credentials.title')}>
      {credentials ? (
        <ul className="space-y-1 text-sm text-slate-800">
          <CredentialRow label={t('opportunities.params.limits.credentials.apify')} configured={credentials.apify_token_configured} />
          <CredentialRow label={t('opportunities.params.limits.credentials.anthropic')} configured={credentials.anthropic_key_configured} />
        </ul>
      ) : (
        <UnavailableNotice />
      )}
    </Block>
  )
}

function SourceRow({ source, status }: { source: SourceKey; status: SourceStatus }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const schedule = !status.enabled
    ? null
    : !status.scheduled
      ? t('opportunities.params.limits.sources.notScheduled')
      : status.due
        ? t('opportunities.params.limits.sources.dueNow')
        : status.next_due_at
          ? t('opportunities.params.limits.sources.nextDue', { when: relativeTime(status.next_due_at, undefined, lng) })
          : null
  const rejected = RULE_CODES.filter((code) => (status.last_run?.rejected_by_rule?.[code] ?? 0) > 0).map(
    (code) => `${ruleLabel(code, lng)} ${status.last_run?.rejected_by_rule?.[code]}`,
  )
  const money = (usd: number) => formatAiCost(usd, lng)
  return (
    <li className="text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium text-slate-900">{sourceLabel(source, lng)}</span>
        <span className={`${pill} ${status.enabled ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-slate-100 text-slate-700 ring-slate-300'}`}>
          {status.enabled ? t('opportunities.params.limits.sources.enabled') : t('opportunities.params.limits.sources.disabled')}
        </span>
      </div>
      <p className="text-xs text-slate-600">{status.last_run ? runStatus(status.last_run, undefined, lng) : t('opportunities.params.limits.sources.never')}</p>
      {rejected.length > 0 && <p className="text-xs text-slate-600">{t('opportunities.params.limits.sources.rejected', { rules: rejected.join(', ') })}</p>}
      {schedule && <p className="text-xs text-slate-600">{schedule}</p>}
      {status.estimated_cost_per_run_usd !== undefined && status.estimated_cost_per_run_usd > 0 && (
        <p className="text-xs text-slate-500">
          {t('opportunities.params.limits.sources.cost', { run: money(status.estimated_cost_per_run_usd), month: money(status.estimated_cost_per_month_usd ?? 0) })}
        </p>
      )}
    </li>
  )
}

/** Only the boolean arrives from the server; there is no value to show. */
function CredentialRow({ label, configured }: { label: string; configured: boolean }) {
  const { t } = useTranslation()
  return (
    <li className="flex items-center gap-2">
      <span>{label}</span>
      <span className={`${pill} ${configured ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
        {configured ? t('opportunities.params.limits.credentials.configured') : t('opportunities.params.limits.credentials.missing')}
      </span>
    </li>
  )
}

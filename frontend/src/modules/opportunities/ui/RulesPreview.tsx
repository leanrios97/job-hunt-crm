import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../../shared/api'
import { useToast } from '../../../shared/feedback'
import { ErrorMessage, useConfirm } from '../../../shared/ui'
import { useApplyRules, useRulesPreview } from '../hooks'
import { ruleLabel } from '../model/rules'
import { sourceLabel } from '../model/sources'
import { KINDS, RULE_CODES, SOURCES, type RulesApplyResult, type RulesFields, type RulesPreview as Preview } from '../model/types'

type Outcome = { key: string; data: Preview; error?: undefined } | { key: string; error: unknown; data?: undefined }

/** The `code` of a 409 the rules endpoints answer with ("busy", "preview_changed"). */
function conflictCode(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 409 || !error.body || typeof error.body !== 'object') return undefined
  const code = (error.body as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

/**
 * "Preview effect" and "Dismiss matching now" for the CANDIDATE rules (the unsaved form values).
 * Both are explicit clicks. A result belongs to the rules it was computed for: it disappears as
 * soon as they change (the "dismissed" banner too). Neither saves the preferences.
 */
export function RulesPreview({ candidate }: { candidate: RulesFields }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const toast = useToast()
  const preview = useRulesPreview()
  const apply = useApplyRules()
  const { confirm, confirmDialog } = useConfirm()
  const key = JSON.stringify(candidate)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [appliedOutcome, setAppliedOutcome] = useState<{ key: string; result: RulesApplyResult } | null>(null)
  const current = outcome?.key === key ? outcome : null
  const data = current?.data
  const applied = appliedOutcome?.key === key ? appliedOutcome.result : null

  async function run() {
    setAppliedOutcome(null)
    setOutcome(null)
    try {
      setOutcome({ key, data: await preview.mutateAsync(candidate) })
    } catch (error) {
      setOutcome({ key, error })
    }
  }

  async function dismissMatching() {
    if (!data || data.affected === 0) return
    await confirm({
      title: t('opportunities.params.preview.confirmTitle'),
      message: t('opportunities.params.preview.confirmMessage', { count: data.affected }),
      confirmLabel: t('opportunities.params.preview.confirmLabel'),
      destructive: true,
      onConfirm: async () => {
        try {
          // The count the preview announced: the server refuses the apply if the inbox changed since.
          const result = await apply.mutateAsync({ ...candidate, confirm_count: data.affected })
          setAppliedOutcome({ key, result })
          // The rows are gone from "new": the preview no longer describes the inbox.
          setOutcome(null)
          toast.success(t('opportunities.params.preview.result', { count: result.dismissed }))
        } catch (error) {
          const code = conflictCode(error)
          if (code === 'preview_changed') {
            // Nothing was dismissed: the preview no longer describes the inbox. Close the dialog.
            setOutcome(null)
            toast.error(t('opportunities.params.preview.changed'))
            return
          }
          toast.error(code === 'busy' ? t('opportunities.params.busy') : error instanceof Error && error.message ? error.message : t('errors.generic'))
          throw error
        }
      },
    })
  }

  return (
    <div role="group" aria-label={t('opportunities.params.preview.button')} className="space-y-3 rounded-md bg-slate-50 p-3">
      <p className="text-xs text-slate-600">{t('opportunities.params.preview.hint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={() => void run()} disabled={preview.isPending} aria-busy={preview.isPending}>
          {preview.isPending ? t('opportunities.params.preview.loading') : t('opportunities.params.preview.button')}
        </button>
        <button type="button" className="btn btn-danger" onClick={() => void dismissMatching()} disabled={!data || data.affected === 0}>
          {t('opportunities.params.preview.apply')}
        </button>
      </div>
      <p className="text-xs text-slate-600">{t('opportunities.params.preview.applyHelp')}</p>

      {current && !current.data && <ErrorMessage error={current.error} />}
      {data && <PreviewResult data={data} lng={lng} />}
      {applied && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <p>{t('opportunities.params.preview.result', { count: applied.dismissed })}</p>
          {applied.truncated && <p className="mt-1 text-xs">{t('opportunities.params.preview.resultTruncated', { scanned: applied.scanned })}</p>}
        </div>
      )}
      {confirmDialog}
    </div>
  )
}

function Breakdown({ title, rows }: { title: string; rows: { key: string; label: string; count: number }[] }) {
  if (rows.length === 0) return null
  return (
    <div>
      <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">{title}</h4>
      <ul className="mt-1 space-y-0.5 text-sm text-slate-800">
        {rows.map((row) => (
          <li key={row.key}>{`${row.label}: ${row.count}`}</li>
        ))}
      </ul>
    </div>
  )
}

function PreviewResult({ data, lng }: { data: Preview; lng?: string }): ReactNode {
  const { t } = useTranslation()
  const rows = <K extends string>(order: readonly K[], counts: Partial<Record<K, number>>, label: (key: K) => string) =>
    order.filter((k) => (counts[k] ?? 0) > 0).map((k) => ({ key: k, label: label(k), count: counts[k] as number }))
  return (
    <div className="space-y-3" aria-live="polite">
      <p className="text-sm font-semibold text-slate-900">{t('opportunities.params.preview.summary', { count: data.affected, scanned: data.scanned })}</p>
      {data.truncated && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {t('opportunities.params.preview.truncated', { scanned: data.scanned })}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Breakdown title={t('opportunities.params.preview.byRule')} rows={rows(RULE_CODES, data.by_rule, (code) => ruleLabel(code, lng))} />
        <Breakdown title={t('opportunities.params.preview.bySource')} rows={rows(SOURCES, data.by_source, (source) => sourceLabel(source, lng))} />
        <Breakdown title={t('opportunities.params.preview.byKind')} rows={rows(KINDS, data.by_kind, (kind) => t(`opportunities.params.preview.kind.${kind}`))} />
      </div>
      {data.samples.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label={t('opportunities.params.preview.samples')} className="w-full text-left text-sm">
            <thead className="text-xs text-slate-600">
              <tr>
                <th scope="col" className="py-1 pr-3 font-medium">
                  {t('opportunities.params.preview.colTitle')}
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  {t('opportunities.params.preview.colSource')}
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  {t('opportunities.params.preview.colRule')}
                </th>
                <th scope="col" className="py-1 font-medium">
                  {t('opportunities.params.preview.colEvidence')}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.samples.map((sample) => (
                <tr key={sample.id} className="border-t border-slate-200">
                  <td className="py-1 pr-3">{sample.title || '—'}</td>
                  <td className="py-1 pr-3">{sourceLabel(sample.source, lng)}</td>
                  <td className="py-1 pr-3">{ruleLabel(sample.rule, lng)}</td>
                  <td className="max-w-xs py-1 break-words text-slate-700">{sample.evidence || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

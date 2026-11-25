import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { formatTokens, formatUsd } from '../model/format'
import type { UsageSummary } from '../model/types'

const num = 'text-right tabular-nums'

/** Calls, tokens and cost per model, most expensive first. */
export function ModelTable({ rows, locale }: { rows: UsageSummary['by_model']; locale: string }) {
  const { t } = useTranslation()
  const tokens = (n: number) => formatTokens(n, locale)
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t('usage.table.model')}</th>
            <th scope="col" className="text-right">{t('usage.table.calls')}</th>
            <th scope="col" className="text-right">{t('usage.table.input')}</th>
            <th scope="col" className="text-right">{t('usage.table.output')}</th>
            <th scope="col" className="text-right">{t('usage.table.cacheWrites')}</th>
            <th scope="col" className="text-right">{t('usage.table.cacheReads')}</th>
            <th scope="col" className="text-right">{t('usage.table.cost')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.model}>
              <th scope="row" className="font-mono text-xs font-normal">{row.model}</th>
              <td className={num}>{row.calls}</td>
              <td className={num}>{tokens(row.input_tokens)}</td>
              <td className={num}>{tokens(row.output_tokens)}</td>
              <td className={num}>{tokens(row.cache_creation_input_tokens)}</td>
              <td className={num}>{tokens(row.cache_read_input_tokens)}</td>
              <td className={`${num} font-medium`}>{formatUsd(row.cost_usd, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The most expensive conversations. A title links to the conversation list filtered by it;
 * a deleted conversation keeps its cost but has nothing to link to.
 */
export function TopConversations({ rows, locale }: { rows: UsageSummary['top_conversations']; locale: string }) {
  const { t } = useTranslation()
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t('usage.table.conversation')}</th>
            <th scope="col" className="text-right">{t('usage.table.calls')}</th>
            <th scope="col" className="text-right">{t('usage.table.cost')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.thread_id}>
              <th scope="row" className="font-normal">
                {row.origin === 'opportunity' ? (
                  <Link className="btn-link" to="/opportunities">
                    {t('usage.table.opportunityAnalysis', { id: row.subject_id ?? '?' })}
                  </Link>
                ) : row.origin === 'content' ? (
                  <Link className="btn-link" to={`/content/projects/${row.subject_id ?? ''}`}>
                    {t('usage.table.contentIdeas', { id: row.subject_id ?? '?' })}
                  </Link>
                ) : row.title ? (
                  <Link className="btn-link" to={`/conversations?search=${encodeURIComponent(row.title)}`}>
                    {row.title}
                  </Link>
                ) : (
                  <span className="text-slate-500 italic">{t('usage.table.deletedConversation')}</span>
                )}
              </th>
              <td className={num}>{row.calls}</td>
              <td className={`${num} font-medium`}>{formatUsd(row.cost_usd, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

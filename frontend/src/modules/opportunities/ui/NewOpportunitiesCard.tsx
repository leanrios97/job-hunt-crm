import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useOpportunitySummary } from '../hooks'

/** Dashboard stat: how many opportunities wait in the inbox. Hidden until the count loads. */
export function NewOpportunitiesCard() {
  const { t } = useTranslation()
  const { data } = useOpportunitySummary()
  const count = data?.counts?.new
  if (typeof count !== 'number') return null
  return (
    <Link to="/opportunities" className="card block px-3 py-2 hover:border-sky-300" aria-label={t('opportunities.dashboard.count', { count })}>
      <span className="block text-xs text-slate-500">{t('opportunities.dashboard.title')}</span>
      <span className={`text-2xl font-semibold ${count > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>{count}</span>
    </Link>
  )
}

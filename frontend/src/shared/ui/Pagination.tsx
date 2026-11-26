import { useTranslation } from 'react-i18next'

export function Pagination({ page, count, pageSize = 25, onPage }: { page: number; count: number; pageSize?: number; onPage: (p: number) => void }) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil(count / pageSize))
  return (
    <nav aria-label={t('pagination.label')} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13.5px] text-ink-2">
      <span>{t('pagination.results', { count })}</span>
      <span className="flex items-center gap-2">
        <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t('pagination.previous')}
        </button>
        <span>{t('pagination.pageOf', { page, pages })}</span>
        <button type="button" className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          {t('pagination.next')}
        </button>
      </span>
    </nav>
  )
}

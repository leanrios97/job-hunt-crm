import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="card mx-auto mt-6 max-w-xl">
      <div className="flex flex-col items-center px-4 py-12 text-center">
        <div aria-hidden="true" className="mb-3 flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5M9 9l4 4M13 9l-4 4" />
          </svg>
        </div>
        <h1 className="page-title">{t('notFound.title')}</h1>
        <Link to="/" className="btn btn-primary mt-5">
          {t('notFound.home')}
        </Link>
      </div>
    </div>
  )
}

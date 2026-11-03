import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="py-16 text-center">
      <h1 className="page-title">{t('notFound.title')}</h1>
      <Link to="/" className="btn-link mt-2 inline-block">
        {t('notFound.home')}
      </Link>
    </div>
  )
}

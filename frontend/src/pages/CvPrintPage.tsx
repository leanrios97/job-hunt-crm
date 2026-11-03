import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { useRenderedCv } from '../api/hooks'
import { ErrorMessage, Loading } from '../components/ui'
import { CvDocument } from '../features/cv/CvDocument'

/** Standalone A4 view: the browser's "Save as PDF" produces the CV. */
export function CvPrintPage() {
  const id = Number(useParams().id)
  const { t } = useTranslation()
  const { data, isLoading, error } = useRenderedCv(id)

  useEffect(() => {
    if (data) document.title = `${data.profile.full_name || 'CV'} - ${data.variant.target_role || data.variant.name}`
    return () => {
      document.title = t('common.appName')
    }
  }, [data, t])

  return (
    <div className="min-h-screen bg-slate-200 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-2">
        <Link to={`/cv-variants/${id}`} className="btn">
          ← {t('cv.backToEditor')}
        </Link>
        <p className="text-xs text-slate-600">{t('cv.printTip')}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!data}>
          {t('common.printSavePdf')}
        </button>
      </div>
      {isLoading && <Loading />}
      <ErrorMessage error={error} />
      {data && <CvDocument cv={data} />}
    </div>
  )
}

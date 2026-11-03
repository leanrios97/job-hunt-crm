import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { cvVariants } from '../api/hooks'
import { Empty, ErrorMessage, TableSkeleton, PageHeader } from '../components/ui'

export function CvVariantsPage() {
  const { t } = useTranslation()
  const { data, isLoading, error } = cvVariants.useList({ ordering: 'name', page_size: 200 })

  return (
    <>
      <PageHeader
        title={t('cv.title')}
        actions={
          <Link to="/cv-variants/new" className="btn btn-primary">
            {t('cv.new')}
          </Link>
        }
      />
      <ErrorMessage error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? (
          <TableSkeleton columns={3} />
        ) : !data?.results.length ? (
          <Empty>{t('cv.empty')}</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('cv.targetRole')}</th>
                <th>{t('cv.language')}</th>
                <th>{t('cv.sections')}</th>
                <th>{t('cv.usedIn')}</th>
                <th>
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((v) => (
                <tr key={v.id}>
                  <td>
                    <Link className="btn-link" to={`/cv-variants/${v.id}`}>
                      {v.name}
                    </Link>
                  </td>
                  <td>{v.target_role || '—'}</td>
                  <td className="uppercase">{v.language}</td>
                  <td className="text-xs text-slate-600">
                    {t('cv.sectionsSummary', {
                      exp: v.experiences.length || t('common.all'),
                      skills: v.skills.length || t('common.all'),
                      projects: v.projects.length || t('common.all'),
                    })}
                  </td>
                  <td>{t('cv.applicationCount', { count: v.application_count })}</td>
                  <td className="text-right">
                    <Link className="btn" to={`/cv/${v.id}/print`}>
                      {t('cv.printView')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

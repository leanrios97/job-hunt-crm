import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { EmptyState, PageHeader, QueryState, TableSkeleton } from '../../../shared/ui'
import { cvVariants } from '../hooks'

/** /cv-variants: one tailored CV per target role. */
export function CvVariantsPage() {
  const { t } = useTranslation()
  const query = cvVariants.useList({ ordering: 'name', page_size: 200 })

  return (
    <>
      <PageHeader
        title={t('cv.title')}
        actions={
          // With no variants yet, the empty state carries the only create button.
          query.data?.results.length !== 0 && (
            <Link to="/cv-variants/new" className="btn btn-primary">
              {t('cv.new')}
            </Link>
          )
        }
      />
      <div className="card overflow-x-auto">
        <QueryState query={query} loading={<TableSkeleton columns={6} />}>
          {(data) =>
            !data.results.length ? (
              <EmptyState
                title={t('cv.emptyTitle')}
                icon={
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3h7l4 4v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
                    <path d="M5 7v13a1 1 0 0 0 1 1h9M14 3v4h5" />
                  </svg>
                }
                action={
                  <Link to="/cv-variants/new" className="btn btn-primary">
                    {t('cv.createFirst')}
                  </Link>
                }
              >
                {t('cv.empty')}
              </EmptyState>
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
            )
          }
        </QueryState>
      </div>
    </>
  )
}

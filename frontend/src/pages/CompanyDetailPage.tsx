import { useTranslation } from 'react-i18next'
import { useConfirm } from '../shared/ui/useConfirm'
import { Link, useNavigate, useParams } from 'react-router'
import { applications, companies, contacts } from '../api/hooks'
import { ApplicationsTable } from '../components/ApplicationsTable'
import { Card, Empty, ErrorMessage, DetailSkeleton, PageHeader } from '../components/ui'
import { LinkedConversations } from '../features/conversations/LinkedConversations'
import { CompanyForm } from './CompanyForm'

export function CompanyDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: company, isLoading, error } = companies.useDetail(id)
  const { data: apps } = applications.useList({ company: id, page_size: 200 })
  const { data: people } = contacts.useList({ company: id, page_size: 200 })
  const remove = companies.useDelete()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !company) return <ErrorMessage error={error} />

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/companies', label: t('companies.title') }}
        title={company.name}
        actions={
          <>
            <Link className="btn" to="/applications/new">
              {t('common.newApplication')}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void confirm({
                  title: t('companies.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/companies')),
                })
              }
            >
              {t('common.delete')}
            </button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('companies.company')}>
          <CompanyForm key={company.updated_at} company={company} />
        </Card>
        <div className="space-y-4">
          <Card title={t('companies.applications')}>
            <ApplicationsTable items={apps?.results ?? []} showCompany={false} />
          </Card>
          <Card title={t('common.contacts')}>
            {people?.results.length ? (
              <ul className="space-y-1">
                {people.results.map((c) => (
                  <li key={c.id}>
                    <Link className="btn-link" to={`/contacts/${c.id}`}>
                      {c.full_name}
                    </Link>{' '}
                    <span className="text-xs text-slate-500">{c.role}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t('companies.noContacts')}</Empty>
            )}
          </Card>
          <LinkedConversations filter={{ company: id }} />
        </div>
      </div>
    </>
  )
}

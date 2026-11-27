import { useTranslation } from 'react-i18next'
import { useConfirm } from '../shared/ui/useConfirm'
import { Link, useNavigate, useParams } from 'react-router'
import { ContactForm, contacts, newProspectPath, useContactActivity } from '../modules/contacts'
import { ApplicationsTable, EventList } from '../modules/applications'
import { Card, Empty, ErrorMessage, DetailSkeleton, PageHeader } from '../shared/ui'
import { LinkedConversations } from '../modules/conversations'

export function ContactDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: contact, isLoading, error } = contacts.useDetail(id)
  const { data: activity } = useContactActivity(id)
  const remove = contacts.useDelete()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !contact) return <ErrorMessage error={error} />

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/contacts', label: t('contacts.title') }}
        title={
          <>
            {contact.full_name}
            {contact.company_name && <span className="ml-2 text-sm font-normal text-ink-3">{contact.company_name}</span>}
          </>
        }
        actions={
          <>
            <Link className="btn" to={newProspectPath(contact)}>
              {t('contacts.createProspect')}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void confirm({
                  title: t('contacts.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/contacts')),
                })
              }
            >
              {t('common.delete')}
            </button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('contacts.contact')}>
          <ContactForm key={contact.updated_at} contact={contact} />
        </Card>
        <div className="space-y-4">
          <Card title={t('contacts.dataApplications')}>
            <ApplicationsTable items={activity?.applications ?? []} />
          </Card>
          <Card title={t('contacts.dataEvents')}>
            {activity?.events.length ? <EventList events={activity.events} showApplication /> : <Empty>{t('contacts.noEvents')}</Empty>}
          </Card>
          <LinkedConversations filter={{ contact: id }} />
        </div>
      </div>
    </>
  )
}


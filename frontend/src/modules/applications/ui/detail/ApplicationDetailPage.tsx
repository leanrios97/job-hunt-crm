import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { choiceLabel, useLocalizedChoices } from '../../../catalogs'
import { formatDate, safeHref } from '../../../../shared/lib'
import { Card, DetailSkeleton, Empty, ErrorMessage, PageHeader, useConfirm } from '../../../../shared/ui'
import { useApplication, useApplicationEvents, useDeleteApplication } from '../../hooks'
import { LinkedConversations } from '../../../conversations'
import { formatSalaryRange } from '../../model/posting'
import { AttachmentsCard } from '../attachments/AttachmentsCard'
import { NextActionIndicator, StaleIndicator, StatusBadge } from '../badges/StatusBadge'
import { AddEventForm, EventList } from '../events/EventTimeline'
import { NextActionCard } from './NextActionCard'
import { StatusSelect } from './StatusSelect'

export function ApplicationDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data: app, isLoading, error } = useApplication(id)
  const { data: timeline } = useApplicationEvents(id)
  const { data: choices } = useLocalizedChoices()
  const { t } = useTranslation()
  const remove = useDeleteApplication()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !app) return <ErrorMessage error={error} />
  const jobHref = safeHref(app.job_url)

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/applications', label: t('applications.title') }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {app.position_title}
            <StatusBadge status={app.status} />
            <StaleIndicator isStale={app.is_stale} days={app.days_since_last_contact} />
            <NextActionIndicator application={app} />
          </span>
        }
        actions={
          <>
            <Link to={`/applications/${id}/edit`} className="btn">
              {t('common.edit')}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void confirm({
                  title: t('applications.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/applications')),
                })
              }
            >
              {t('common.delete')}
            </button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <NextActionCard app={app} />

          <Card title={t('applications.details')}>
            <StatusSelect app={app} statuses={choices?.status ?? []} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <Row label={t('common.company')}>
                <Link className="btn-link" to={`/companies/${app.company}`}>
                  {app.company_name}
                </Link>
              </Row>
              <Row label={t('common.stageReached')}>{choiceLabel('stage_reached', app.stage_reached, choices?.stage_reached)}</Row>
              <Row label={t('common.source')}>{choiceLabel('source', app.source, choices?.source)}</Row>
              <Row label={t('common.applied')}>{formatDate(app.applied_at)}</Row>
              <Row label={t('common.lastContact')}>
                {formatDate(app.last_contact_at)}
                {app.days_since_last_contact !== null && (
                  <span className="text-slate-500"> {t('applications.daysAgo', { count: app.days_since_last_contact })}</span>
                )}
              </Row>
              <Row label={t('applications.posting.range')}>{formatSalaryRange(app)}</Row>
              <Row label={t('applications.salaryExpectation')}>{app.salary_expectation}</Row>
              <Row label={t('applications.posting.workMode')}>{app.work_mode && choiceLabel('work_mode', app.work_mode, choices?.work_mode)}</Row>
              <Row label={t('common.location')}>{app.location}</Row>
              <Row label={t('applications.posting.seniority')}>{app.seniority && choiceLabel('seniority', app.seniority, choices?.seniority)}</Row>
              <Row label={t('applications.cvVariant')}>
                {app.cv_variant ? (
                  <Link className="btn-link" to={`/cv-variants/${app.cv_variant}`}>
                    {app.cv_variant_name}
                  </Link>
                ) : null}
              </Row>
              <Row label={t('applications.jobPosting')}>
                {jobHref ? (
                  <a className="btn-link break-all" href={jobHref} target="_blank" rel="noopener noreferrer">
                    {t('applications.openPosting')}
                  </a>
                ) : (
                  // Not an http(s) URL: shown as text, never as a clickable href.
                  app.job_url && <span className="break-all">{app.job_url}</span>
                )}
              </Row>
            </dl>
            {app.notes && <p className="mt-3 whitespace-pre-line border-t border-slate-100 pt-3 text-slate-700">{app.notes}</p>}
          </Card>

          <Card title={t('common.contacts')}>
            {app.contacts_detail.length === 0 ? (
              <Empty>{t('applications.noContacts')}</Empty>
            ) : (
              <ul className="space-y-2">
                {app.contacts_detail.map((c) => (
                  <li key={c.id}>
                    <Link className="btn-link" to={`/contacts/${c.id}`}>
                      {c.full_name}
                    </Link>
                    <span className="block text-xs text-slate-500">{[c.role, c.email].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <AttachmentsCard applicationId={id} />

          <LinkedConversations filter={{ application: id }} />
        </div>

        <div className="space-y-4 lg:col-span-2">
          {app.job_description && <JobDescriptionCard description={app.job_description} />}

          <Card title={t('applications.timeline')}>
            <AddEventForm applicationId={id} contacts={app.contacts_detail} />
            <div className="mt-5">
              {timeline?.results.length ? <EventList events={timeline.results} /> : <Empty>{t('applications.noEvents')}</Empty>}
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

/** A label and its value; "—" when there is no value (null, undefined, false or ''). */
function Row({ label, children }: { label: string; children?: ReactNode }) {
  const id = useId()
  const empty = children === null || children === undefined || children === false || children === ''
  return (
    <>
      <dt id={id} className="text-xs font-medium text-slate-500">
        {label}
      </dt>
      <dd aria-labelledby={id}>{empty ? '—' : children}</dd>
    </>
  )
}

/** The posting's description, collapsed by default so the timeline stays in view. */
function JobDescriptionCard({ description }: { description: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  return (
    <Card
      title={t('applications.posting.jobDescription')}
      actions={
        <button type="button" className="btn-link text-xs" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => setOpen((o) => !o)}>
          {open ? t('applications.posting.hideDescription') : t('applications.posting.showDescription')}
        </button>
      }
    >
      {open && (
        <p id={bodyId} className="whitespace-pre-line text-slate-700">
          {description}
        </p>
      )}
    </Card>
  )
}

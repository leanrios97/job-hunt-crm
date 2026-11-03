import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../shared/ui/useConfirm'
import { Link, useNavigate, useParams } from 'react-router'
import { applications, events, useCompleteNextAction } from '../api/hooks'
import type { JobApplication, StatusChoice } from '../api/types'
import { AttachmentsCard } from '../components/AttachmentsCard'
import { AddEventForm, EventList } from '../components/EventTimeline'
import { NextActionIndicator, StaleIndicator, StatusBadge } from '../components/StatusBadge'
import { Card, Empty, ErrorMessage, DetailSkeleton, PageHeader } from '../components/ui'
import { useMoveApplication } from '../features/board/useMoveApplication'
import { LinkedConversations } from '../features/conversations/LinkedConversations'
import { choiceLabel, selectableOptions, useLocalizedChoices } from '../i18n/choices'
import { formatDate } from '../lib/format'

export function ApplicationDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data: app, isLoading, error } = applications.useDetail(id)
  const { data: timeline } = events.useList({ application: id, ordering: '-date', page_size: 200 })
  const { data: choices } = useLocalizedChoices()
  const { t } = useTranslation()
  const remove = applications.useDelete()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !app) return <ErrorMessage error={error} />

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
              <Row label={t('applications.salary')}>{app.salary_expectation || '—'}</Row>
              <Row label={t('applications.cvVariant')}>
                {app.cv_variant ? (
                  <Link className="btn-link" to={`/cv-variants/${app.cv_variant}`}>
                    {app.cv_variant_name}
                  </Link>
                ) : (
                  '—'
                )}
              </Row>
              <Row label={t('applications.jobPosting')}>
                {app.job_url ? (
                  <a className="btn-link break-all" href={app.job_url} target="_blank" rel="noreferrer">
                    {t('applications.openPosting')}
                  </a>
                ) : (
                  '—'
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

        <Card title={t('applications.timeline')} className="lg:col-span-2">
          <AddEventForm applicationId={id} contacts={app.contacts_detail} />
          <div className="mt-5">
            {timeline?.results.length ? <EventList events={timeline.results} /> : <Empty>{t('applications.noEvents')}</Empty>}
          </div>
        </Card>
      </div>
    </>
  )
}

/**
 * Changes the status in place. Reuses the board's move mutation (PATCH status), so the
 * backend validates the catalog value and records the timeline note; every query is
 * refetched afterwards, which refreshes the badge and the timeline.
 */
function StatusSelect({ app, statuses }: { app: JobApplication; statuses: StatusChoice[] }) {
  const { t } = useTranslation()
  const id = useId()
  const move = useMoveApplication()
  const options = selectableOptions(statuses, app.status)
  const value = move.isPending ? move.variables.status : app.status

  return (
    <div className="mb-3 border-b border-slate-100 pb-3">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-500">
        {t('common.status')}
      </label>
      <select
        id={id}
        className="input"
        value={value}
        disabled={move.isPending || options.length === 0}
        onChange={(e) => {
          const status = e.target.value
          if (status && status !== app.status) move.mutate({ id: app.id, status, title: app.position_title })
        }}
      >
        {options.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <div className="mt-2 empty:hidden">
      </div>
    </div>
  )
}

/** The pending next step, front and center, with a one-click "done". */
function NextActionCard({ app }: { app: JobApplication }) {
  const { t } = useTranslation()
  const complete = useCompleteNextAction()
  const headingId = useId()
  const editUrl = `/applications/${app.id}/edit`
  const tone = app.next_action_overdue
    ? 'border-red-300 bg-red-50'
    : app.next_action_due_today
      ? 'border-amber-300 bg-amber-50'
      : ''

  return (
    <section aria-labelledby={headingId} className={`card ${app.next_action ? tone : ''}`}>
      <div className="card-title flex items-center justify-between gap-2">
        <h2 id={headingId}>{t('nextAction.title')}</h2>
        {app.next_action && (
          <Link to={editUrl} className="btn-link text-xs" aria-label={t('nextAction.edit')}>
            {t('common.edit')}
          </Link>
        )}
      </div>
      <div className="p-4">
        {app.next_action ? (
          <>
            <p className="font-medium text-slate-900">{app.next_action}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              {t('nextAction.dueOn', { date: formatDate(app.next_action_due) })}
              {app.next_action_overdue && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">{t('nextAction.overdue')}</span>
              )}
              {app.next_action_due_today && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">{t('nextAction.dueToday')}</span>
              )}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" className="btn btn-primary" disabled={complete.isPending} onClick={() => complete.mutate(app.id)}>
                {complete.isPending ? t('common.saving') : t('nextAction.markDone')}
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">
            {t('nextAction.none')}{' '}
            <Link to={editUrl} className="btn-link">
              {t('nextAction.add')}
            </Link>
          </p>
        )}
      </div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

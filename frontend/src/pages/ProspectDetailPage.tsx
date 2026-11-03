import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../shared/ui/useConfirm'
import { validationError } from '../shared/api/fieldErrors'
import { Link, useNavigate, useParams } from 'react-router'
import { prospects, useAddProspectEvent, useConvertProspect, useProspectEvents, useProspectTransition } from '../api/hooks'
import { PROSPECT_CLOSE_REASONS, type Prospect, type ProspectEvent } from '../api/types'
import { Modal } from '../components/Modal'
import { Empty, ErrorMessage, DetailSkeleton, PageHeader, SelectField, TextAreaField, TextField } from '../components/ui'
import { FollowUpIndicator, ProspectStatusBadge } from '../features/prospects/ProspectBadges'
import { ACTION_PATHS, availableActions, nextActionLabel, type ProspectAction } from '../features/prospects/logic'
import { formatDate, todayIso } from '../lib/format'
import { useTodayDefault } from '../lib/useTodayDefault'

export function ProspectDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: prospect, isLoading, error } = prospects.useDetail(id)
  const remove = prospects.useDelete()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !prospect) return <ErrorMessage error={error} />

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/prospects', label: t('prospects.title') }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {prospect.company_name}
            {prospect.contact_detail && <span className="font-normal text-slate-500">· {prospect.contact_detail.full_name}</span>}
            <ProspectStatusBadge status={prospect.status} />
            <FollowUpIndicator prospect={prospect} />
          </span>
        }
        actions={
          <>
            <Link to={`/prospects/${id}/edit`} className="btn">
              {t('common.edit')}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void confirm({
                  title: t('prospects.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/prospects')),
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
          <ActionsCard prospect={prospect} />
          <NextStepCard prospect={prospect} />
          <DetailsCard prospect={prospect} />
        </div>
        <Section title={t('prospects.timeline')} className="lg:col-span-2">
          <AddNoteForm prospectId={id} />
          <Timeline prospectId={id} />
        </Section>
      </div>
    </>
  )
}

/** A card that is also a named region, so it can be found by its title. */
function Section({ title, className = '', tone = '', children }: { title: string; className?: string; tone?: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className={`card ${tone} ${className}`}>
      <div className="card-title">
        <h2 id={headingId}>{title}</h2>
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

const ACTION_LABELS = {
  markSent: 'prospects.actions.markSent',
  logFollowUp: 'prospects.actions.logFollowUp',
  gotReply: 'prospects.actions.gotReply',
  call: 'prospects.actions.call',
} as const

/** Quick actions for the current status, with one shared date (today unless changed). */
function ActionsCard({ prospect }: { prospect: Prospect }) {
  const { t } = useTranslation()
  const transition = useProspectTransition(prospect.id)
  const date = useTodayDefault()
  const [closeReason, setCloseReason] = useState('')
  const [converting, setConverting] = useState(false)
  const actions = availableActions(prospect)
  const stepActions = actions.filter((a): a is keyof typeof ACTION_LABELS => a in ACTION_LABELS)
  const usesDate = actions.some((a) => a !== 'convert')

  const run = (action: Exclude<ProspectAction, 'convert'>, extra: { close_reason?: string } = {}) =>
    transition.mutate({ path: ACTION_PATHS[action], data: { date: date.resolve(), ...extra } }, { onSuccess: date.reset })

  return (
    <Section title={t('prospects.actions.title')}>
      <div className="space-y-3">
        {prospect.status === 'closed' && prospect.close_reason && (
          <p className="text-sm font-medium text-slate-700">
            {t('prospects.actions.closedAs', { reason: t(`prospects.closeReasons.${prospect.close_reason}`) })}
          </p>
        )}
        {prospect.application !== null && (
          <Link className="btn" to={`/applications/${prospect.application}`}>
            {t('prospects.actions.viewApplication')}
          </Link>
        )}
        {actions.length === 0 && prospect.application === null && <p className="text-sm text-slate-500">{t('prospects.actions.none')}</p>}

        {usesDate && (
          <TextField
            label={t('prospects.actions.date')}
            type="date"
            required
            max={todayIso()}
            hint={t('prospects.actions.dateHint')}
            value={date.value}
            onChange={(e) => date.set(e.target.value)}
          />
        )}
        {stepActions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {stepActions.map((action, i) => (
              <button
                key={action}
                type="button"
                className={`btn ${i === 0 ? 'btn-primary' : ''}`}
                disabled={transition.isPending || !date.value}
                onClick={() => run(action)}
              >
                {t(ACTION_LABELS[action])}
              </button>
            ))}
          </div>
        )}
        {actions.includes('close') && (
          <div className="flex flex-wrap items-end gap-2">
            <SelectField
              className="min-w-40 flex-1"
              label={t('prospects.actions.closeReason')}
              emptyLabel="—"
              options={PROSPECT_CLOSE_REASONS.filter((r) => r !== 'converted').map((r) => ({ value: r, label: t(`prospects.closeReasons.${r}`) }))}
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={transition.isPending || !closeReason || !date.value}
              onClick={() => run('close', { close_reason: closeReason })}
            >
              {t('prospects.actions.close')}
            </button>
          </div>
        )}
        {actions.includes('convert') && (
          <button type="button" className="btn" onClick={() => setConverting(true)}>
            {t('prospects.actions.convert')}
          </button>
        )}
      </div>
      {converting && <ConvertDialog prospect={prospect} onClose={() => setConverting(false)} />}
    </Section>
  )
}

/** Asks for the position title, creates the application and opens it. */
function ConvertDialog({ prospect, onClose }: { prospect: Prospect; onClose: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const convert = useConvertProspect(prospect.id)
  const [title, setTitle] = useState('')
  const [missing, setMissing] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      setMissing(true)
      return
    }
    convert.mutate(title.trim(), { onSuccess: (application) => navigate(`/applications/${application.id}`) })
  }

  return (
    <Modal title={t('prospects.actions.convertTitle')} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-3">
        <TextField
          label={t('prospects.actions.positionTitle')}
          required
          data-autofocus
          maxLength={200}
          value={title}
          hint={t('prospects.actions.convertHint', { company: prospect.company_name })}
          error={missing && !title.trim() ? t('prospects.actions.positionRequired') : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={convert.isPending}>
            {convert.isPending ? t('common.saving') : t('prospects.actions.createApplication')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function NextStepCard({ prospect: p }: { prospect: Prospect }) {
  const { t } = useTranslation()
  const tone = p.next_action_overdue ? 'border-red-300 bg-red-50' : p.next_action_due_today ? 'border-amber-300 bg-amber-50' : ''
  return (
    <Section title={t('prospects.nextStep')} tone={p.next_action ? tone : ''}>
      {p.next_action ? (
        <>
          <p className="font-medium text-slate-900">{nextActionLabel(p.next_action)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {t('nextAction.dueOn', { date: formatDate(p.next_action_due) })}
            {p.next_action_overdue && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">{t('nextAction.overdue')}</span>
            )}
            {p.next_action_due_today && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">{t('nextAction.dueToday')}</span>
            )}
          </p>
        </>
      ) : (
        <p className="text-sm text-slate-500">{t('prospects.noNextStep')}</p>
      )}
    </Section>
  )
}

function DetailsCard({ prospect: p }: { prospect: Prospect }) {
  const { t } = useTranslation()
  return (
    <Section title={t('prospects.details')}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <Row label={t('common.company')}>
          <Link className="btn-link" to={`/companies/${p.company}`}>
            {p.company_name}
          </Link>
        </Row>
        <Row label={t('common.contact')}>
          {p.contact_detail ? (
            <>
              <Link className="btn-link" to={`/contacts/${p.contact_detail.id}`}>
                {p.contact_detail.full_name}
              </Link>
              {p.contact_detail.role && <span className="text-slate-500"> · {p.contact_detail.role}</span>}
            </>
          ) : (
            '—'
          )}
        </Row>
        <Row label={t('prospects.segment')}>{t(`prospects.segments.${p.segment}`)}</Row>
        <Row label={t('prospects.channel')}>{t(`prospects.channels.${p.channel}`)}</Row>
        <Row label={t('prospects.language')}>{t(`prospects.languages.${p.language}`)}</Row>
        <Row label={t('prospects.sentAt')}>{formatDate(p.sent_at)}</Row>
        <Row label={t('prospects.followUp1At')}>{formatDate(p.follow_up_1_at)}</Row>
        <Row label={t('prospects.followUp2At')}>{formatDate(p.follow_up_2_at)}</Row>
        {p.application !== null && (
          <Row label={t('prospects.application')}>
            <Link className="btn-link" to={`/applications/${p.application}`}>
              {p.application_title}
            </Link>
          </Row>
        )}
      </dl>
      {p.hook && <Block label={t('prospects.hook')}>{p.hook}</Block>}
      {p.message && <Block label={t('prospects.message')}>{p.message}</Block>}
      {p.notes && <Block label={t('common.notes')}>{p.notes}</Block>}
    </Section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="whitespace-pre-line text-slate-700">{children}</p>
    </div>
  )
}

const EVENT_TONE: Partial<Record<ProspectEvent['event_type'], string>> = {
  sent: 'bg-sky-600',
  follow_up: 'bg-indigo-600',
  reply: 'bg-teal-600',
  call: 'bg-emerald-600',
  converted: 'bg-emerald-600',
  closed: 'bg-zinc-500',
}

function Timeline({ prospectId }: { prospectId: number }) {
  const { t } = useTranslation()
  const { data: events } = useProspectEvents(prospectId)
  if (!events?.length) return <Empty>{t('prospects.noEvents')}</Empty>
  return (
    <ol className="relative mt-5 space-y-3 border-l border-slate-200 pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-2 ring-white ${EVENT_TONE[e.event_type] ?? 'bg-slate-400'}`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <time dateTime={e.date} className="text-xs text-slate-500">
              {formatDate(e.date)}
            </time>
            <span className="font-medium">{t(`prospects.eventTypes.${e.event_type}`)}</span>
            {e.contact_name && (
              <span className="text-slate-600">
                {t('events.with')}{' '}
                <Link className="btn-link" to={`/contacts/${e.contact}`}>
                  {e.contact_name}
                </Link>
              </span>
            )}
          </div>
          {e.description && <p className="mt-0.5 whitespace-pre-line text-slate-700">{e.description}</p>}
        </li>
      ))}
    </ol>
  )
}

function AddNoteForm({ prospectId }: { prospectId: number }) {
  const { t } = useTranslation()
  const add = useAddProspectEvent(prospectId)
  const date = useTodayDefault()
  const [description, setDescription] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(
      { date: date.resolve(), event_type: 'note', description },
      {
        onSuccess: () => {
          setDescription('')
          date.reset()
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-3" aria-label={t('prospects.noteForm')}>
      <TextField label={t('common.date')} type="date" required max={todayIso()} value={date.value} onChange={(e) => date.set(e.target.value)} />
      <TextAreaField
        className="sm:col-span-3"
        label={t('common.description')}
        required
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="flex items-center gap-3 sm:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={add.isPending}>
          {add.isPending ? t('common.saving') : t('prospects.addNote')}
        </button>
        <ErrorMessage error={validationError(add.error)} />
      </div>
    </form>
  )
}

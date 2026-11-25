import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { formatDateTime } from '../../../shared/lib'
import { Card, EmptyState, ErrorMessage, Loading, PageHeader } from '../../../shared/ui'
import { useCreateInterviewSession, useInterviewSessions } from '../hooks'
import { SessionView } from './SessionView'

export const INTERVIEW_PATH = '/profile/interview'

/** /profile/interview (start or resume an interview) and /profile/interview/:sessionId. */
export function InterviewPage() {
  const { sessionId } = useParams()
  return sessionId ? <SessionView key={sessionId} sessionId={sessionId} /> : <SessionList />
}

function SessionList() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const sessions = useInterviewSessions()
  const create = useCreateInterviewSession()

  function start() {
    create.mutate(undefined, { onSuccess: (session) => navigate(`${INTERVIEW_PATH}/${session.id}`) })
  }

  const startButton = (
    <button type="button" className="btn btn-primary" onClick={start} disabled={create.isPending}>
      {create.isPending ? t('interview.starting') : t('interview.start')}
    </button>
  )
  const empty = sessions.data?.results.length === 0

  return (
    <>
      {/* With no interviews yet, the empty state carries the only start button. */}
      <PageHeader title={t('interview.title')} actions={empty ? undefined : startButton} />
      {empty ? (
        <div className="card">
          <EmptyState
            title={t('interview.emptyTitle')}
            icon={
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
                <path d="M9 10h6M9 14h4" />
              </svg>
            }
            action={startButton}
          >
            {t('interview.emptyBody')}
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="mb-4 max-w-prose text-slate-600">{t('interview.intro')}</p>
          <Card title={t('interview.previous')}>
            {sessions.error ? (
              <ErrorMessage error={sessions.error} />
            ) : !sessions.data ? (
              <Loading />
            ) : (
              <ul className="divide-y divide-slate-100">
                {sessions.data.results.map((session) => (
                  <li key={session.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                    <Link to={`${INTERVIEW_PATH}/${session.id}`} className="btn-link min-h-6">
                      {t('interview.sessionName', { date: formatDateTime(session.created_at) })}
                    </Link>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{t(`interview.phases.${session.phase}`)}</span>
                    <span className={`text-xs ${session.pending_count > 0 ? 'font-medium text-amber-800' : 'text-slate-500'}`}>
                      {t('interview.pendingCount', { count: session.pending_count })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  )
}

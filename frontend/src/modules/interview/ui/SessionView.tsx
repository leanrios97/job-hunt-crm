import { useTranslation } from 'react-i18next'
import { ErrorMessage, PageHeader } from '../../../shared/ui'
import { useInterviewSession } from '../hooks'
import { InterviewChat } from './InterviewChat'
import { PhaseStepper } from './PhaseStepper'
import { ProposalsPanel } from './ProposalsPanel'

/** One interview: progress and chat on the left, the proposals to review on the right (stacked on phones). */
export function SessionView({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const session = useInterviewSession(sessionId)

  return (
    <>
      <PageHeader title={t('interview.title')} back={{ to: '/profile/interview', label: t('interview.back') }} />
      {session.error ? (
        <ErrorMessage error={session.error} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
          <div className="flex min-w-0 flex-col gap-4">
            {session.data && <PhaseStepper phase={session.data.phase} />}
            <InterviewChat sessionId={sessionId} />
          </div>
          <ProposalsPanel sessionId={sessionId} />
        </div>
      )}
    </>
  )
}

import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorMessage, Loading } from '../../../shared/ui'
import { useProposals } from '../hooks'
import { useProfile } from '../../profile'
import { currentRecord, type ProfileData } from '../model/payload'
import { ProposalCard } from './ProposalCard'

/** The pending proposals to review (live-updated by the chat) and, collapsed, the resolved ones. */
export function ProposalsPanel({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const titleId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const pending = useProposals(sessionId, 'pending')
  const approved = useProposals(sessionId, 'approved')
  const rejected = useProposals(sessionId, 'rejected')
  // The current profile: what an update replaces and what a delete removes.
  const profile = useProfile().data as ProfileData | undefined
  const resolved = [...(approved.data ?? []), ...(rejected.data ?? [])].sort((a, b) =>
    (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''),
  )

  return (
    <section aria-labelledby={titleId} className="card self-start lg:sticky lg:top-4">
      <h2 id={titleId} ref={headingRef} tabIndex={-1} className="card-title">
        {t('interview.proposals.title')}
      </h2>
      <div className="space-y-3 p-3">
        {pending.error ? (
          <ErrorMessage error={pending.error} />
        ) : !pending.data ? (
          <Loading />
        ) : pending.data.length === 0 ? (
          <p className="py-4 text-center text-slate-500">{t('interview.proposals.empty')}</p>
        ) : (
          pending.data.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              sessionId={sessionId}
              proposal={proposal}
              current={currentRecord(profile, proposal.target, proposal.target_id)}
              // The card leaves the list: hand focus to the panel instead of losing it to <body>.
              onResolved={() => headingRef.current?.focus()}
            />
          ))
        )}
        {resolved.length > 0 && (
          <details className="rounded-md border border-slate-200">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700">
              {t('interview.proposals.resolved', { count: resolved.length })}
            </summary>
            <div className="space-y-3 p-3 pt-0">
              {resolved.map((proposal) => (
                // Shown as proposed: the profile now holds (or no longer has) these values.
                <ProposalCard key={proposal.id} sessionId={sessionId} proposal={proposal} />
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  )
}

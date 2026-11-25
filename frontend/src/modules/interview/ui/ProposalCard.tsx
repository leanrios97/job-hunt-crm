import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useToast } from '../../../shared/feedback'
import en from '../../../shared/i18n/locales/en.json'
import { TextAreaField, TextField } from '../../../shared/ui'
import { useApproveProposal, useRejectProposal } from '../hooks'
import { fromDraft, isLongField, proposalRows, toDraft, valueText, type PayloadRow } from '../model/payload'
import { resolveError, type ResolveError } from '../model/resolveError'
import type { Proposal, ProposalPayload } from '../model/types'

type FieldKey = keyof typeof en.interview.fields
const isFieldKey = (field: string): field is FieldKey => Object.hasOwn(en.interview.fields, field)

const BADGE = 'rounded px-1.5 py-0.5 text-xs font-medium'
const OP_STYLES = {
  create: 'bg-emerald-50 text-emerald-800',
  update: 'bg-sky-50 text-sky-800',
  delete: 'bg-red-50 text-red-800',
} as const

interface ProposalCardProps {
  sessionId: string
  proposal: Proposal
  /** The record the proposal changes, as the profile has it now (undefined when unknown). */
  current?: Record<string, unknown>
  /** Called once the proposal was approved or rejected (it leaves the pending list). */
  onResolved?: () => void
}

/** One proposal: what it changes and why, with approve, reject and edit-then-approve. */
export function ProposalCard({ sessionId, proposal, current, onResolved }: ProposalCardProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const headingId = useId()
  const approve = useApproveProposal(sessionId)
  const reject = useRejectProposal(sessionId)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<ResolveError | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)

  const isPending = proposal.status === 'pending'
  // An edited payload makes no sense for a delete: the backend refuses it.
  const canEdit = isPending && proposal.op !== 'delete'
  const busy = approve.isPending || reject.isPending
  const fieldLabel = (field: string) => (isFieldKey(field) ? t(`interview.fields.${field}`) : field)
  const fieldErrors = error?.kind === 'fields' ? error.fields : {}

  useEffect(() => {
    if (editing) formRef.current?.querySelector<HTMLElement>('input, textarea')?.focus()
  }, [editing])

  function onFailure(failure: unknown) {
    const reason = resolveError(failure)
    // The list is refetched (hooks) and this card may leave it, so these outlive the card.
    if (reason?.kind === 'conflict' || reason?.kind === 'targetMissing') {
      toast.error(t(reason.kind === 'conflict' ? 'interview.proposals.conflict' : 'interview.proposals.targetMissing'))
      setError(null)
      return
    }
    setError(reason)
    if (reason?.kind === 'fields' && canEdit && !editing) {
      setDraft(toDraft(proposal.payload))
      setEditing(true)
    }
  }

  function approveWith(payload?: ProposalPayload) {
    setError(null)
    approve.mutate({ id: proposal.id, payload }, { onSuccess: () => onResolved?.(), onError: onFailure })
  }

  function rejectIt() {
    setError(null)
    reject.mutate(proposal.id, { onSuccess: () => onResolved?.(), onError: onFailure })
  }

  function startEditing() {
    setDraft(toDraft(proposal.payload))
    setError(null)
    setEditing(true)
  }

  function cancelEditing() {
    setEditing(false)
    setError(null)
    // The form is gone: back to the button that opened it.
    requestAnimationFrame(() => editRef.current?.focus())
  }

  function submitEdited(event: FormEvent) {
    event.preventDefault()
    approveWith(fromDraft(draft, proposal.payload))
  }

  return (
    <article aria-labelledby={headingId} className="rounded-md border border-slate-200 bg-white p-3">
      <header className="mb-2 flex flex-wrap items-center gap-1.5">
        <h3 id={headingId} className="mr-1 font-semibold text-slate-800">
          {t(`interview.targets.${proposal.target}`)}
        </h3>
        <span className={`${BADGE} ${OP_STYLES[proposal.op]}`}>{t(`interview.ops.${proposal.op}`)}</span>
        {proposal.inferred && <span className={`${BADGE} bg-amber-100 text-amber-900`}>{t('interview.proposals.inferred')}</span>}
        {proposal.status !== 'pending' && (
          <span className={`${BADGE} ml-auto bg-slate-100 text-slate-700`}>{t(`interview.proposals.status.${proposal.status}`)}</span>
        )}
      </header>

      {proposal.rationale && (
        <p className="mb-2 text-slate-600">
          <span className="font-medium text-slate-700">{t('interview.proposals.rationale')}: </span>
          <span>{proposal.rationale}</span>
        </p>
      )}

      {editing ? (
        <form ref={formRef} onSubmit={submitEdited} aria-label={t('interview.proposals.editLabel')} className="space-y-2">
          {Object.keys(proposal.payload).map((field) => {
            const props = {
              label: fieldLabel(field),
              value: draft[field] ?? '',
              error: fieldErrors[field],
              disabled: busy,
            }
            return isLongField(field, draft[field] ?? '') ? (
              <TextAreaField key={field} {...props} rows={4} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} />
            ) : (
              <TextField key={field} {...props} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} />
            )
          })}
          <ErrorNotice error={error} payloadFields={Object.keys(proposal.payload)} fieldLabel={fieldLabel} />
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t('interview.proposals.approveEdited')}
            </button>
            <button type="button" className="btn" onClick={cancelEditing} disabled={busy}>
              {t('interview.proposals.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <Changes proposal={proposal} current={current} fieldLabel={fieldLabel} />
          <ErrorNotice error={error} payloadFields={[]} fieldLabel={fieldLabel} />
          {isPending && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" onClick={() => approveWith()} disabled={busy}>
                {t('interview.proposals.approve')}
              </button>
              {canEdit && (
                <button ref={editRef} type="button" className="btn" onClick={startEditing} disabled={busy}>
                  {t('interview.proposals.edit')}
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={rejectIt} disabled={busy}>
                {t('interview.proposals.reject')}
              </button>
            </div>
          )}
        </>
      )}
    </article>
  )
}

function Changes({ proposal, current, fieldLabel }: { proposal: Proposal; current?: Record<string, unknown>; fieldLabel: (field: string) => string }) {
  const { t } = useTranslation()
  const rows = proposalRows(proposal, current)
  const isDelete = proposal.op === 'delete'
  return (
    <>
      {isDelete && <p className="mb-1 font-medium text-red-800">{t('interview.proposals.removes')}</p>}
      {rows.length > 0 ? (
        <FieldList rows={rows} fieldLabel={fieldLabel} />
      ) : isDelete ? (
        <p className="text-slate-600">
          {t('interview.proposals.unknownRow', { target: t(`interview.targets.${proposal.target}`), id: proposal.target_id })}
        </p>
      ) : (
        <p className="text-slate-600">{t('interview.proposals.noChanges')}</p>
      )}
    </>
  )
}

function FieldList({ rows, fieldLabel }: { rows: PayloadRow[]; fieldLabel: (field: string) => string }) {
  const { t } = useTranslation()
  const show = (value: unknown) => valueText(value) || t('interview.proposals.emptyValue')
  return (
    <dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
      {rows.map((row) => (
        <div key={row.field} className="contents">
          <dt className="text-xs font-medium text-slate-500">{fieldLabel(row.field)}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap text-slate-900">
            <span>{show(row.value)}</span>
            {'previous' in row && <span className="block text-xs text-slate-500">{t('interview.proposals.previous', { value: show(row.previous) })}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The card's own errors; field errors of edited fields are shown next to each field instead. */
function ErrorNotice({ error, payloadFields, fieldLabel }: { error: ResolveError | null; payloadFields: string[]; fieldLabel: (field: string) => string }) {
  const { t } = useTranslation()
  if (!error) return null
  const others = error.kind === 'fields' ? Object.entries(error.fields).filter(([field]) => !payloadFields.includes(field)) : []
  const message =
    error.kind === 'fields'
      ? t('interview.proposals.fixFields')
      : error.kind === 'invalid'
        ? `${t('interview.proposals.invalid')}${error.detail ? ` ${error.detail}` : ''}`
        : t('interview.proposals.failed')
  return (
    <div role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
      <p>{message}</p>
      {others.length > 0 && (
        <ul className="mt-1 list-disc pl-4">
          {others.map(([field, text]) => (
            <li key={field}>{`${fieldLabel(field)}: ${text}`}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

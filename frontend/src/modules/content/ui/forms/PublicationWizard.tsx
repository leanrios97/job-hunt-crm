import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ALL, type Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { Modal, SelectField, TextAreaField, TextField } from '../../../../shared/ui'
import { content, useConvertIdea, useCreatePublication } from '../../hooks'
import { translate, useContentT, type ContentT } from '../../i18n'
import {
  EMPTY_DRAFT,
  STEP_IDS,
  buildPayload,
  firstErrorStep,
  mapPublicationErrors,
  nextStep,
  prevStep,
  progress,
  validateStep,
  type PublicationDraft,
  type PublicationErrors,
  type StepErrors,
  type WizardKind,
} from '../../model/publication'
import { METRIC_FIELDS, PIECE_FORMATS, PLATFORMS, type PieceFormat, type Platform } from '../../model/types'

interface PublicationWizardProps {
  kind: WizardKind
  /** Fixed project (opened from a project); omitted, the first step also asks for it. */
  projectId?: Id
  onClose: () => void
}

/**
 * Step-by-step modal that registers (`published`) or plans (`planned`) one publication with a
 * single request. Each step is validated before moving on; API errors send the user back to the
 * step that holds the failing field.
 */
export function PublicationWizard({ kind, projectId: fixedProject, onClose }: PublicationWizardProps) {
  const t = useContentT()
  const ids = STEP_IDS[kind]
  const needsProject = fixedProject === undefined
  const [draft, setDraft] = useState<PublicationDraft>(EMPTY_DRAFT)
  const [step, setStep] = useState(0)
  const [clientErrors, setClientErrors] = useState<StepErrors>({})
  const [apiErrors, setApiErrors] = useState<PublicationErrors | null>(null)
  const [saving, setSaving] = useState(false)
  const convertedPiece = useRef<Id | undefined>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const create = useCreatePublication()
  const convert = useConvertIdea()
  const pieceSave = content.pieces.useSave()

  const projectId = fixedProject ?? (draft.project ? Number(draft.project) : undefined)
  const context = { needsProject }
  const stepId = ids[step]
  const isLast = step === ids.length - 1

  // Moving between steps lands the keyboard on the first control (the modal only does it on open).
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    body.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus()
  }, [step])

  const update = (patch: Partial<PublicationDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    const touched = Object.keys(patch).flatMap((key) => (key === 'metrics' ? METRIC_FIELDS : [key]))
    setClientErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !touched.includes(key))))
    setApiErrors((current) => (current ? { ...current, fields: Object.fromEntries(Object.entries(current.fields).filter(([key]) => !touched.includes(key))) } : current))
  }

  const fieldError = (name: string) => (clientErrors[name] ? t(`stepErrors.${clientErrors[name]}`) : apiErrors?.fields[name])

  const submit = async (skipMetrics = false) => {
    const effective = skipMetrics ? { ...draft, metrics: EMPTY_DRAFT.metrics } : draft
    const invalidStep = firstErrorStep(kind, effective, context)
    if (invalidStep !== null) {
      setStep(invalidStep)
      setClientErrors(validateStep(kind, invalidStep, effective, context))
      return
    }
    setSaving(true)
    setApiErrors(null)
    try {
      let pieceId = convertedPiece.current
      if (effective.ideaId && pieceId === undefined) {
        // The idea becomes a piece first; a retry after a failed save reuses that piece.
        const piece = await convert.mutateAsync(Number(effective.ideaId))
        pieceId = piece.id
        convertedPiece.current = piece.id
        if (effective.format !== piece.format) await pieceSave.mutateAsync({ id: piece.id, data: { format: effective.format } })
      }
      await create.mutateAsync(buildPayload(kind, effective, { projectId: projectId as number, pieceId }))
      toast.success(translate(kind === 'published' ? 'toasts.publicationRegistered' : 'toasts.publicationPlanned'))
      onClose()
    } catch (error) {
      const mapped = mapPublicationErrors(error, kind)
      if (mapped.general.length === 0 && Object.keys(mapped.fields).length === 0) mapped.general.push(translate('errors.generic'))
      setApiErrors(mapped)
      if (mapped.step !== null) setStep(mapped.step)
    } finally {
      setSaving(false)
    }
  }

  const goNext = () => {
    const errors = validateStep(kind, step, draft, context)
    setClientErrors(errors)
    if (Object.keys(errors).length > 0) return
    if (isLast) void submit()
    else setStep(nextStep(step, ids.length))
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!saving) goNext()
  }

  const goBack = () => {
    setClientErrors({})
    setStep(prevStep(step))
  }

  const stepTitle = t(`wizard.steps.${kind}.${stepId}`)
  const label = t('wizard.progress', { current: step + 1, total: ids.length, title: stepTitle })

  return (
    <Modal title={t(`wizard.${kind}.title`)} onClose={onClose} busy={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div>
          <p className="text-sm font-medium text-slate-700">{label}</p>
          <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={1}
            aria-valuemax={ids.length}
            aria-valuenow={step + 1}
            className="mt-1 h-1.5 overflow-hidden rounded bg-slate-200"
          >
            <div className="h-full rounded bg-sky-700 transition-all" style={{ width: `${progress(step, ids.length)}%` }} />
          </div>
          <ol className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            {ids.map((id, index) => (
              <li key={id} aria-current={index === step ? 'step' : undefined} className={index === step ? 'font-semibold text-sky-800' : undefined}>
                {`${index + 1}. ${t(`wizard.steps.${kind}.${id}`)}`}
              </li>
            ))}
          </ol>
        </div>

        {apiErrors && apiErrors.general.length > 0 && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {apiErrors.general.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        )}

        <div ref={body} className="space-y-3">
          {stepId === 'what' && (
            <WhatStep kind={kind} draft={draft} projectId={projectId} needsProject={needsProject} update={update} error={fieldError} t={t} />
          )}
          {stepId === 'where' && <WhereStep draft={draft} projectId={projectId} update={update} error={fieldError} t={t} />}
          {stepId === 'when' && <WhenStep draft={draft} projectId={projectId} update={update} error={fieldError} t={t} />}
          {stepId === 'metrics' && <MetricsStep draft={draft} update={update} error={fieldError} t={t} />}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          {step > 0 && (
            <button type="button" className="btn" onClick={goBack} disabled={saving}>
              {t('wizard.back')}
            </button>
          )}
          {stepId === 'metrics' && (
            <button type="button" className="btn" onClick={() => void submit(true)} disabled={saving}>
              {t('wizard.skipMetrics')}
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t('common.saving') : isLast ? t('common.save') : t('wizard.next')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

interface StepProps {
  draft: PublicationDraft
  update: (patch: Partial<PublicationDraft>) => void
  error: (field: string) => string | undefined
  t: ContentT
}

interface ProjectScoped extends StepProps {
  projectId: Id | undefined
}

function WhatStep({ kind, draft, projectId, needsProject, update, error, t }: ProjectScoped & { kind: WizardKind; needsProject: boolean }) {
  const hasIdea = draft.ideaId !== ''
  return (
    <>
      {needsProject && <ProjectField draft={draft} update={update} error={error} t={t} />}
      {kind === 'planned' && projectId !== undefined && <IdeaPicker draft={draft} projectId={projectId} update={update} t={t} />}
      <TextField
        label={t('fields.title')}
        required
        data-autofocus={needsProject ? undefined : true}
        maxLength={300}
        value={draft.title}
        disabled={hasIdea}
        error={error('title')}
        onChange={(e) => update({ title: e.target.value })}
      />
      <TextAreaField
        label={t('fields.shortDescription')}
        value={draft.description}
        disabled={hasIdea}
        error={error('description')}
        onChange={(e) => update({ description: e.target.value })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TopicField draft={draft} projectId={projectId} disabled={hasIdea} update={update} error={error} t={t} />
        <SelectField
          label={t('fields.format')}
          required
          options={PIECE_FORMATS.map((f) => ({ value: f, label: t(`formats.${f}`) }))}
          value={draft.format}
          error={error('format')}
          onChange={(e) => update({ format: e.target.value as PieceFormat })}
        />
      </div>
    </>
  )
}

function ProjectField({ draft, update, error, t }: StepProps) {
  const projects = content.projects.useList({ ...ALL })
  const options = (projects.data?.results ?? []).map((p) => ({ value: String(p.id), label: p.name }))
  return (
    <SelectField
      label={t('wizard.project')}
      required
      data-autofocus
      emptyLabel={t('wizard.chooseProject')}
      options={options}
      value={draft.project}
      error={error('project')}
      // A different project invalidates everything that was chosen inside the previous one.
      onChange={(e) => update({ project: e.target.value, topic: '', account: '', ideaId: '' })}
    />
  )
}

function IdeaPicker({ draft, projectId, update, t }: { draft: PublicationDraft; projectId: Id; update: StepProps['update']; t: ContentT }) {
  const ideas = content.ideas.useList({ ...ALL, project: projectId, status: 'accepted' })
  const list = ideas.data?.results ?? []
  if (list.length === 0 && !draft.ideaId) return null
  const choose = (value: string) => {
    const idea = list.find((i) => String(i.id) === value)
    if (!idea) return update({ ideaId: '', title: '', description: '', topic: '' })
    update({ ideaId: value, title: idea.title, description: idea.description, topic: idea.topic ? String(idea.topic) : '' })
  }
  return (
    <SelectField
      label={t('wizard.fromIdea')}
      emptyLabel={t('wizard.noIdea')}
      options={list.map((i) => ({ value: String(i.id), label: i.title }))}
      value={draft.ideaId}
      hint={t('wizard.fromIdeaHint')}
      onChange={(e) => choose(e.target.value)}
    />
  )
}

function TopicField({ draft, projectId, disabled, update, error, t }: ProjectScoped & { disabled: boolean }) {
  const topics = content.topics.useList({ ...ALL, project: projectId ?? 0 })
  const save = content.topics.useSave()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const options = (topics.data?.results ?? []).map((topic) => ({ value: String(topic.id), label: topic.name }))
  const createError = save.error ? mapPublicationErrors(save.error, 'published') : null

  const create = () => {
    if (!name.trim() || projectId === undefined) return
    save.mutate(
      { data: { project: projectId, name: name.trim() } },
      {
        onSuccess: (topic) => {
          update({ topic: String(topic.id) })
          setName('')
          setCreating(false)
        },
      },
    )
  }

  return (
    <div>
      <SelectField
        label={t('fields.topic')}
        emptyLabel={t('fields.noTopic')}
        options={options}
        value={draft.topic}
        disabled={disabled}
        error={error('topic')}
        onChange={(e) => update({ topic: e.target.value })}
      />
      {!disabled && projectId !== undefined && !creating && (
        <button type="button" className="btn-link mt-1 text-xs" onClick={() => setCreating(true)}>
          {t('wizard.newTopic')}
        </button>
      )}
      {creating && (
        <div className="mt-2 space-y-2 rounded-md border border-slate-200 p-2">
          <TextField
            label={t('wizard.topicName')}
            maxLength={200}
            value={name}
            error={createError ? [...Object.values(createError.fields), ...createError.general].join(' ') : undefined}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                create()
              }
            }}
          />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={save.isPending || !name.trim()} onClick={create}>
              {t('wizard.createTopic')}
            </button>
            <button type="button" className="btn" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Account select; a project without accounts gets an inline form to create the first one. */
function AccountField({ draft, projectId, update, error, t }: ProjectScoped) {
  const accounts = content.accounts.useList({ ...ALL, project: projectId ?? 0 })
  const save = content.accounts.useSave()
  const [platform, setPlatform] = useState<Platform>('instagram')
  const [handle, setHandle] = useState('')
  const options = (accounts.data?.results ?? []).map((a) => ({ value: String(a.id), label: `${t(`platforms.${a.platform}`)} · ${a.handle}` }))
  const none = accounts.isSuccess && options.length === 0 && projectId !== undefined
  const createError = save.error ? mapPublicationErrors(save.error, 'published') : null

  const create = () => {
    if (!handle.trim() || projectId === undefined) return
    save.mutate(
      { data: { project: projectId, platform, handle: handle.trim() } },
      {
        onSuccess: (account) => {
          update({ account: String(account.id) })
          setHandle('')
        },
      },
    )
  }

  return (
    <div className="space-y-2">
      <SelectField
        label={t('fields.account')}
        required
        emptyLabel={t('fields.chooseAccount')}
        options={options}
        value={draft.account}
        error={error('account')}
        hint={none ? t('wizard.noAccounts') : undefined}
        onChange={(e) => update({ account: e.target.value })}
      />
      {none && (
        <div className="space-y-2 rounded-md border border-slate-200 p-2">
          <SelectField
            label={t('fields.platform')}
            options={PLATFORMS.map((p) => ({ value: p, label: t(`platforms.${p}`) }))}
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
          />
          <TextField
            label={t('fields.handle')}
            maxLength={200}
            value={handle}
            error={createError ? [...Object.values(createError.fields), ...createError.general].join(' ') : undefined}
            onChange={(e) => setHandle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                create()
              }
            }}
          />
          <button type="button" className="btn btn-primary" disabled={save.isPending || !handle.trim()} onClick={create}>
            {t('wizard.createAccount')}
          </button>
        </div>
      )}
    </div>
  )
}

function WhereStep({ draft, projectId, update, error, t }: ProjectScoped) {
  return (
    <>
      <AccountField draft={draft} projectId={projectId} update={update} error={error} t={t} />
      <TextField label={t('fields.publishedAt')} required type="date" value={draft.date} error={error('date')} onChange={(e) => update({ date: e.target.value })} />
      <TextField label={t('fields.variantUrl')} type="url" placeholder="https://" value={draft.url} error={error('url')} onChange={(e) => update({ url: e.target.value })} />
      <TextAreaField label={t('fields.caption')} value={draft.caption} error={error('caption')} onChange={(e) => update({ caption: e.target.value })} />
    </>
  )
}

function WhenStep({ draft, projectId, update, error, t }: ProjectScoped) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('fields.productionDate')} type="date" value={draft.productionDate} error={error('productionDate')} onChange={(e) => update({ productionDate: e.target.value })} />
        <TextField label={t('wizard.plannedAt')} required type="date" value={draft.date} error={error('date')} onChange={(e) => update({ date: e.target.value })} />
      </div>
      <AccountField draft={draft} projectId={projectId} update={update} error={error} t={t} />
    </>
  )
}

function MetricsStep({ draft, update, error, t }: StepProps) {
  return (
    <>
      <p className="text-sm text-slate-600">{t('wizard.metricsHint')}</p>
      {error('metricsDate') && <p className="text-xs text-red-700">{error('metricsDate')}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {METRIC_FIELDS.map((field) => (
          <TextField
            key={field}
            label={t(`metricFields.${field}`)}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={draft.metrics[field]}
            error={error(field)}
            onChange={(e) => update({ metrics: { ...draft.metrics, [field]: e.target.value } })}
          />
        ))}
      </div>
    </>
  )
}

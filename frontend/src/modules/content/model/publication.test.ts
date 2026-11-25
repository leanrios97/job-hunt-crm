import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../shared/api'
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
} from './publication'

const draft = (o: Partial<PublicationDraft> = {}): PublicationDraft => ({ ...EMPTY_DRAFT, ...o })
const ctx = { needsProject: false }

describe('step navigation', () => {
  it('has three steps for a published record and two for a plan', () => {
    expect(STEP_IDS.published).toEqual(['what', 'where', 'metrics'])
    expect(STEP_IDS.planned).toEqual(['what', 'when'])
  })

  it('moves within bounds', () => {
    expect(nextStep(0, 3)).toBe(1)
    expect(nextStep(2, 3)).toBe(2)
    expect(prevStep(1)).toBe(0)
    expect(prevStep(0)).toBe(0)
  })

  it('reports progress as the share of steps reached', () => {
    expect(progress(0, 3)).toBeCloseTo(33.3, 0)
    expect(progress(2, 3)).toBe(100)
  })
})

describe('validateStep (published)', () => {
  it('requires a title in step 1, and a project only when asked', () => {
    expect(validateStep('published', 0, draft(), ctx)).toEqual({ title: 'required' })
    expect(validateStep('published', 0, draft({ title: '  ' }), ctx)).toEqual({ title: 'required' })
    expect(validateStep('published', 0, draft({ title: 'Hola' }), { needsProject: true })).toEqual({ project: 'required' })
    expect(validateStep('published', 0, draft({ title: 'Hola', project: '3' }), { needsProject: true })).toEqual({})
  })

  it('requires account and date in step 2 and a valid URL when given', () => {
    expect(validateStep('published', 1, draft(), ctx)).toEqual({ account: 'required', date: 'required' })
    expect(validateStep('published', 1, draft({ account: '1', date: '2026-10-01', url: 'nope' }), ctx)).toEqual({ url: 'invalidUrl' })
    expect(validateStep('published', 1, draft({ account: '1', date: '2026-10-01', url: 'https://x.com/p/1' }), ctx)).toEqual({})
  })

  it('treats metrics as optional but rejects non-integers and negatives', () => {
    expect(validateStep('published', 2, draft(), ctx)).toEqual({})
    const metrics = { ...EMPTY_DRAFT.metrics, views: '120', likes: '-1', saves: '2.5', shares: 'x' }
    expect(validateStep('published', 2, draft({ metrics }), ctx)).toEqual({
      likes: 'invalidMetric',
      saves: 'invalidMetric',
      shares: 'invalidMetric',
    })
  })
})

describe('validateStep (planned)', () => {
  it('requires account and planned date in step 2', () => {
    expect(validateStep('planned', 1, draft(), ctx)).toEqual({ account: 'required', date: 'required' })
  })

  it('rejects a production date after the publication date', () => {
    const d = draft({ account: '1', date: '2026-11-10', productionDate: '2026-11-12' })
    expect(validateStep('planned', 1, d, ctx)).toEqual({ productionDate: 'productionAfterPublication' })
  })
})

describe('firstErrorStep', () => {
  it('finds the earliest step that holds an invalid field', () => {
    const d = draft({ title: 'x', account: '1', date: '2026-10-01', metrics: { ...EMPTY_DRAFT.metrics, views: '-3' } })
    expect(firstErrorStep('published', d, ctx)).toBe(2)
    expect(firstErrorStep('published', draft(), ctx)).toBe(0)
    expect(firstErrorStep('published', draft({ title: 'x', account: '1', date: '2026-10-01' }), ctx)).toBeNull()
  })
})

describe('buildPayload', () => {
  const base = draft({
    project: '4',
    title: ' Reel viejo ',
    description: 'desc',
    topic: '7',
    format: 'photo',
    account: '2',
    date: '2026-10-01',
    url: ' https://instagram.com/p/1 ',
    caption: 'texto',
    metrics: { ...EMPTY_DRAFT.metrics, views: '1500', likes: '20' },
  })

  it('builds the published payload with only the metrics that were filled', () => {
    expect(buildPayload('published', base, { projectId: 4 })).toEqual({
      project: 4,
      piece: { title: 'Reel viejo', description: 'desc', topic: 7, format: 'photo' },
      account: 2,
      status: 'published',
      published_at: '2026-10-01T12:00:00',
      url: 'https://instagram.com/p/1',
      caption: 'texto',
      metrics: { date: '2026-10-01', views: 1500, likes: 20 },
    })
  })

  it('omits metrics when none was filled and the topic when none was chosen', () => {
    const payload = buildPayload('published', draft({ ...base, topic: '', metrics: EMPTY_DRAFT.metrics }), { projectId: 4 })
    expect(payload).not.toHaveProperty('metrics')
    expect((payload.piece as { topic?: number }).topic).toBeUndefined()
  })

  it('builds a scheduled payload with the production date', () => {
    const payload = buildPayload('planned', draft({ ...base, productionDate: '2026-09-28' }), { projectId: 4 })
    expect(payload).toEqual({
      project: 4,
      piece: { title: 'Reel viejo', description: 'desc', topic: 7, format: 'photo' },
      production_date: '2026-09-28',
      account: 2,
      status: 'scheduled',
      scheduled_at: '2026-10-01T12:00:00',
    })
  })

  it('reuses an existing piece id instead of a new piece', () => {
    const payload = buildPayload('planned', draft({ ...base, productionDate: '' }), { projectId: 4, pieceId: 11 })
    expect(payload.piece).toBe(11)
    expect(payload).not.toHaveProperty('production_date')
  })
})

describe('mapPublicationErrors', () => {
  it('flattens nested errors to draft fields, in Spanish, and points at the first step with errors', () => {
    const error = new ApiError(400, {
      piece: { title: ['This field may not be blank.'] },
      variant: {
        published_at: ['A published variant requires a publication date.'],
        non_field_errors: ['The fields piece, account must make a unique set.'],
      },
      metrics: { views: ['Ensure this value is greater than or equal to 0.'] },
    })
    const mapped = mapPublicationErrors(error, 'published')
    expect(mapped.fields).toEqual({
      title: 'Este campo no puede estar vacío.',
      date: 'Una publicación publicada requiere fecha de publicación.',
      views: 'El valor no puede ser negativo.',
    })
    expect(mapped.general).toEqual(['Ya existe un registro con esos mismos datos.'])
    expect(mapped.step).toBe(0)
  })

  it('maps top-level and string errors', () => {
    const error = new ApiError(400, {
      account: ['Invalid pk "9" - object does not exist.'],
      metrics: 'Metrics are only allowed for published content.',
    })
    const mapped = mapPublicationErrors(error, 'published')
    expect(mapped.fields).toEqual({ account: 'La opción elegida ya no existe.' })
    expect(mapped.general).toEqual(['Solo se pueden cargar métricas en una publicación ya publicada.'])
    expect(mapped.step).toBe(1)
  })

  it('maps variant account and planning fields on a plan', () => {
    const error = new ApiError(400, {
      variant: {
        account: ['The account must belong to the same project as the piece.'],
        scheduled_at: ['Datetime has wrong format. Use one of these formats instead: YYYY-MM-DDThh:mm.'],
      },
      piece: { production_date: ['Date has wrong format. Use one of these formats instead: YYYY-MM-DD.'] },
    })
    const mapped = mapPublicationErrors(error, 'planned')
    expect(Object.keys(mapped.fields).sort()).toEqual(['account', 'date', 'productionDate'])
    expect(mapped.step).toBe(1)
  })

  it('has no errors without a failure and keeps a plain error message as a general one', () => {
    expect(mapPublicationErrors(null, 'planned')).toEqual({ fields: {}, general: [], step: null })
    expect(mapPublicationErrors(new Error('Network down'), 'planned').general).toEqual(['Network down'])
  })
})

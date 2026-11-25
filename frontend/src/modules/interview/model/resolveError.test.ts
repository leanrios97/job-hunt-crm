import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../shared/api'
import { resolveError } from './resolveError'

describe('resolveError', () => {
  it('is nothing without an error', () => {
    expect(resolveError(null)).toBeNull()
  })

  it('tells an already resolved proposal from one whose target row is gone (409)', () => {
    expect(resolveError(new ApiError(409, { detail: 'x', code: 'not_pending' }))).toEqual({ kind: 'conflict' })
    expect(resolveError(new ApiError(409, { detail: 'x', code: 'target_missing' }))).toEqual({ kind: 'targetMissing' })
    expect(resolveError(new ApiError(409, null))).toEqual({ kind: 'conflict' })
  })

  it('keeps the field errors of an invalid payload (400)', () => {
    expect(resolveError(new ApiError(400, { email: ['Enter a valid email address.'], name: 'Required.' }))).toEqual({
      kind: 'fields',
      fields: { email: 'Enter a valid email address.', name: 'Required.' },
    })
  })

  it('reports a 400 without field errors as invalid, with its detail', () => {
    expect(resolveError(new ApiError(400, { detail: 'The payload is empty.' }))).toEqual({ kind: 'invalid', detail: 'The payload is empty.' })
  })

  it('reports anything else as a failure', () => {
    expect(resolveError(new ApiError(500, null))).toEqual({ kind: 'failed' })
    expect(resolveError(new Error('boom'))).toEqual({ kind: 'failed' })
  })
})

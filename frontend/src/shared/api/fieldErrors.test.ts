import { describe, expect, it } from 'vitest'
import { ApiError } from './client'
import { unmappedErrors } from './fieldErrors'

const validation = (body: unknown) => new ApiError(400, body)

describe('unmappedErrors', () => {
  it('returns the error when a field error has no control on the form', () => {
    const error = validation({ name: ['Required.'], order: ['Invalid.'] })
    expect(unmappedErrors(error, ['name'])).toBe(error)
  })

  it('returns null when every field error is shown next to its control', () => {
    expect(unmappedErrors(validation({ name: ['Required.'] }), ['name', 'role'])).toBeNull()
  })

  it('returns null for general errors (the mutation toast reports them)', () => {
    expect(unmappedErrors(validation({ detail: 'Server error' }), [])).toBeNull()
    expect(unmappedErrors(new Error('offline'), [])).toBeNull()
  })
})

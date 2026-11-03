import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { createMutationFeedback } from './mutationFeedback'

function setup() {
  const toast = { success: vi.fn(), error: vi.fn() }
  const translate = (key: string) => `t(${key})`
  return { toast, ...createMutationFeedback(toast, translate) }
}

describe('mutation feedback', () => {
  it('toasts the translated success message from meta', () => {
    const { toast, onSuccess } = setup()
    onSuccess({ successMessage: 'toasts.saved' })
    expect(toast.success).toHaveBeenCalledWith('t(toasts.saved)')
  })

  it('stays silent on success without a success message', () => {
    const { toast, onSuccess } = setup()
    onSuccess(undefined)
    onSuccess({})
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('toasts the ApiError message by default', () => {
    const { toast, onError } = setup()
    onError(new ApiError(500, { detail: 'Server exploded' }), undefined)
    expect(toast.error).toHaveBeenCalledWith('Server exploded')
  })

  it('falls back to the generic message for non-Error failures', () => {
    const { toast, onError } = setup()
    onError('weird', undefined)
    expect(toast.error).toHaveBeenCalledWith('t(errors.generic)')
  })

  it('prefixes the specific error with the meta error message', () => {
    const { toast, onError } = setup()
    onError(new ApiError(409, { detail: 'In use' }), { errorMessage: 'toasts.deleteFailed' })
    expect(toast.error).toHaveBeenCalledWith('t(toasts.deleteFailed) In use')
  })

  it('stays silent when the caller reports errors itself', () => {
    const { toast, onError } = setup()
    onError(new ApiError(500, { detail: 'x' }), { errorMessage: false })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('leaves field validation errors to the form but toasts general ones', () => {
    const { toast, onError } = setup()
    onError(new ApiError(400, { name: ['Required.'] }), { inlineFieldErrors: true })
    expect(toast.error).not.toHaveBeenCalled()
    onError(new ApiError(400, { detail: 'Locked.' }), { inlineFieldErrors: true })
    expect(toast.error).toHaveBeenCalledWith('Locked.')
  })
})

import { QueryClientProvider, useMutation, type MutationMeta } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../shared/api/client'
import { Toaster } from '../shared/feedback/Toaster'
import { toastStore } from '../shared/feedback/toastStore'
import { createQueryClient } from './queryClient'

afterEach(() => act(() => toastStore.clear()))

function Trigger({ fail, meta }: { fail?: boolean; meta?: MutationMeta }) {
  const mutation = useMutation({
    mutationFn: async () => {
      if (fail) throw new ApiError(500, { detail: 'Server exploded' })
      return 'ok'
    },
    meta,
  })
  return (
    <button type="button" onClick={() => mutation.mutate()}>
      run
    </button>
  )
}

function renderWithClient(ui: ReactNode) {
  const client = createQueryClient({ queries: { retry: false } })
  render(
    <QueryClientProvider client={client}>
      {ui}
      <Toaster />
    </QueryClientProvider>,
  )
}

describe('createQueryClient mutation feedback', () => {
  it('shows the meta success message as a toast', async () => {
    const user = userEvent.setup()
    renderWithClient(<Trigger meta={{ successMessage: 'toasts.saved' }} />)
    await user.click(screen.getByRole('button', { name: 'run' }))
    expect(await within(screen.getByRole('status')).findByText('Changes saved.')).toBeInTheDocument()
  })

  it('shows the API error message as an error toast by default', async () => {
    const user = userEvent.setup()
    renderWithClient(<Trigger fail />)
    await user.click(screen.getByRole('button', { name: 'run' }))
    expect(await within(screen.getByRole('alert')).findByText('Server exploded')).toBeInTheDocument()
  })
})

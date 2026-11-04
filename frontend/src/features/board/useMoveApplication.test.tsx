import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../shared/feedback/Toaster'
import { toastStore } from '../../shared/feedback/toastStore'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useMoveApplication } from './useMoveApplication'

function Mover() {
  // The board's options: it reports failures itself but keeps the success toast.
  const move = useMoveApplication({ silentError: true })
  return (
    <button type="button" onClick={() => move.mutate({ id: 1, status: 'interview', title: 'Dev' })}>
      move
    </button>
  )
}

function renderMover() {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <Mover />
      <Toaster />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

afterEach(() => {
  act(() => toastStore.clear())
  vi.unstubAllGlobals()
})

describe('useMoveApplication', () => {
  it('keeps the success toast when the caller adds its own meta', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ id: 1, status: 'interview' })))
    const user = renderMover()
    await user.click(screen.getByRole('button', { name: 'move' }))
    expect(await screen.findByText('Status updated.')).toBeInTheDocument()
  })

  it('stays silent on failure when the caller reports errors itself', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ detail: 'Nope' }, 400)))
    const user = renderMover()
    await user.click(screen.getByRole('button', { name: 'move' }))
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByText('Nope')).not.toBeInTheDocument()
  })
})

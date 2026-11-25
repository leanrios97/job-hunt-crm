import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import { CompanyForm } from './CompanyForm'

function renderForm(response: () => Response) {
  vi.stubGlobal('fetch', vi.fn(async () => response()))
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <CompanyForm />
      <Toaster />
    </QueryClientProvider>,
  )
}

async function submit(name = 'Acme') {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Name' }), name)
  await user.click(screen.getByRole('button', { name: 'Save company' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('CompanyForm feedback', () => {
  it('confirms a save with a success toast instead of an inline label', async () => {
    renderForm(() => jsonResponse({ id: 1, name: 'Acme' }, 201))
    await submit()
    expect(await within(screen.getByRole('status')).findByText('Company saved.')).toBeInTheDocument()
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('keeps validation errors inline and does not toast them', async () => {
    renderForm(() => jsonResponse({ name: ['A company with this name already exists.'] }, 400))
    await submit()
    const form = screen.getByRole('button', { name: 'Save company' }).closest('form')!
    expect(await within(form).findByText(/already exists/)).toBeInTheDocument()
    expect(screen.getByTestId('toaster')).not.toHaveTextContent('already exists')
  })

  it('toasts a general server error once, not inline', async () => {
    renderForm(() => jsonResponse({ detail: 'Database is locked.' }, 503))
    await submit()
    await waitFor(() => expect(within(screen.getByTestId('toaster')).getByRole('alert')).toHaveTextContent('Database is locked.'))
    expect(screen.getAllByText('Database is locked.')).toHaveLength(1)
  })
})

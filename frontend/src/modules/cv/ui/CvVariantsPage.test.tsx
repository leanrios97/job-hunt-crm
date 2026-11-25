import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import { CvVariantsPage } from './CvVariantsPage'

afterEach(() => vi.unstubAllGlobals())

describe('CvVariantsPage', () => {
  it('explains variants and offers to create the first one when there are none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(paginated([]))))
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <CvVariantsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'No CV variants yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create your first variant' })).toHaveAttribute('href', '/cv-variants/new')
  })
it('shows the error with a retry, not the empty state, when the list fails to load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ detail: 'Server error' }, 500)))
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <CvVariantsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'No CV variants yet' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Create your first variant' })).not.toBeInTheDocument()
  })
})


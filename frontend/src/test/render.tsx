import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { vi } from 'vitest'
import type { Choices } from '../modules/catalogs'
import { createQueryClient } from '../app/queryClient'
import { Toaster } from '../shared/feedback/Toaster'
import { jsonResponse, makeChoices } from './fixtures'

/** A QueryClient like the app's (mutation toasts included) without query retries. */
export function createTestQueryClient() {
  return createQueryClient({ queries: { retry: false } })
}

/** Renders with a fresh QueryClient and serves `/api/choices/` (other GETs get `fallback`). */
export function renderWithChoices(ui: ReactElement, choices: Choices = makeChoices(), fallback: unknown = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => jsonResponse(String(url).startsWith('/api/choices/') ? choices : fallback)),
  )
  const qc = createTestQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      {ui}
      <Toaster />
    </QueryClientProvider>,
  )
}

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { vi } from 'vitest'
import type { Choices } from '../api/types'
import { jsonResponse, makeChoices } from './fixtures'

/** Renders with a fresh QueryClient and serves `/api/choices/` (other GETs get `fallback`). */
export function renderWithChoices(ui: ReactElement, choices: Choices = makeChoices(), fallback: unknown = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => jsonResponse(String(url).startsWith('/api/choices/') ? choices : fallback)),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

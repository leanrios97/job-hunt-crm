import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Toaster } from '../shared/feedback/Toaster'
import '../shared/i18n'
import { createQueryClient } from './queryClient'

const defaultClient = createQueryClient()

/** App-wide providers: server state (React Query, with mutation toasts), i18n and the toaster. */
export function AppProviders({ children, client = defaultClient }: { children: ReactNode; client?: QueryClient }) {
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster />
    </QueryClientProvider>
  )
}

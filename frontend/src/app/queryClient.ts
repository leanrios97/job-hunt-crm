import { QueryClient, type QueryClientConfig } from '@tanstack/react-query'

/** The app's QueryClient: shared query defaults (overridable, e.g. `retry: false` in tests). */
export function createQueryClient(defaultOptions: QueryClientConfig['defaultOptions'] = {}) {
  return new QueryClient({
    defaultOptions: {
      ...defaultOptions,
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, ...defaultOptions.queries },
    },
  })
}

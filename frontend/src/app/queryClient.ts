import { MutationCache, QueryClient, type QueryClientConfig } from '@tanstack/react-query'
import { ApiError } from '../shared/api'
import { createMutationFeedback, toast } from '../shared/feedback'
import i18n from '../shared/i18n'
// Registers what the not-yet-migrated reads derive from; every client (app and tests) needs it.
import './legacyInvalidation'

// Keys come from mutation meta at runtime, so they bypass the typed key union.
const translate = (key: string) => (i18n.t as unknown as (k: string) => string)(key)

/**
 * The app's QueryClient: shared query defaults (overridable, e.g. `retry: false` in tests)
 * and a MutationCache that turns `mutation.meta` into success/error toasts.
 *
 * A write whose response was lost (`outcomeUnknown`) may have been saved; no single module
 * knows what it touched, so everything on screen is refetched to show the real state.
 */
export function createQueryClient(defaultOptions: QueryClientConfig['defaultOptions'] = {}) {
  const feedback = createMutationFeedback(toast, translate)
  const client: QueryClient = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: (_data, _variables, _context, mutation) => feedback.onSuccess(mutation.meta),
      onError: (error, _variables, _context, mutation) => {
        feedback.onError(error, mutation.meta)
        if (error instanceof ApiError && error.outcomeUnknown) void client.invalidateQueries()
      },
    }),
    defaultOptions: {
      ...defaultOptions,
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, ...defaultOptions.queries },
    },
  })
  return client
}

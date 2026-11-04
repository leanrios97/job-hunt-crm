import { MutationCache, QueryClient, type QueryClientConfig } from '@tanstack/react-query'
import { createMutationFeedback, toast } from '../shared/feedback'
import i18n from '../shared/i18n'
// Registers what the not-yet-migrated reads derive from; every client (app and tests) needs it.
import './legacyInvalidation'

// Keys come from mutation meta at runtime, so they bypass the typed key union.
const translate = (key: string) => (i18n.t as unknown as (k: string) => string)(key)

/**
 * The app's QueryClient: shared query defaults (overridable, e.g. `retry: false` in tests)
 * and a MutationCache that turns `mutation.meta` into success/error toasts.
 */
export function createQueryClient(defaultOptions: QueryClientConfig['defaultOptions'] = {}) {
  const feedback = createMutationFeedback(toast, translate)
  return new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: (_data, _variables, _context, mutation) => feedback.onSuccess(mutation.meta),
      onError: (error, _variables, _context, mutation) => feedback.onError(error, mutation.meta),
    }),
    defaultOptions: {
      ...defaultOptions,
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, ...defaultOptions.queries },
    },
  })
}

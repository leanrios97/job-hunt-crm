import type { MutationMeta } from '@tanstack/react-query'
import { hasFieldErrors } from '../api/fieldErrors'

/** Feedback a mutation asks for through `meta`; the QueryClient's MutationCache acts on it. */
export interface MutationFeedbackMeta extends Record<string, unknown> {
  /** i18n key shown as a success toast. Omit for silent successes. */
  successMessage?: string
  /**
   * i18n key prefixed to the error's own message in the error toast; `false` when the
   * caller reports the error itself (e.g. inside a dialog). Default: the error's message.
   */
  errorMessage?: string | false
  /** The form renders per-field validation errors, so only general errors are toasted. */
  inlineFieldErrors?: boolean
}

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: MutationFeedbackMeta
  }
}

interface FeedbackToast {
  success: (message: string) => unknown
  error: (message: string) => unknown
}

/** Builds the MutationCache callbacks that turn `mutation.meta` into toasts. */
export function createMutationFeedback(toast: FeedbackToast, translate: (key: string) => string) {
  return {
    onSuccess(meta: MutationMeta | undefined) {
      if (meta?.successMessage) toast.success(translate(meta.successMessage))
    },
    onError(error: unknown, meta: MutationMeta | undefined) {
      if (meta?.errorMessage === false) return
      if (meta?.inlineFieldErrors && hasFieldErrors(error)) return
      const detail = error instanceof Error && error.message ? error.message : translate('errors.generic')
      toast.error(meta?.errorMessage ? `${translate(meta.errorMessage)} ${detail}` : detail)
    },
  }
}

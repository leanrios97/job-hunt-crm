import type { MutationMeta } from '@tanstack/react-query'
import { hasFieldErrors } from '../api'
import type { TranslationKey } from '../i18n'

/**
 * Feedback a mutation asks for through `meta`; the QueryClient's MutationCache acts on it.
 * A type alias, not an interface: it then satisfies React Query's `Record<string, unknown>`
 * bound without an index signature, so unknown keys and mistyped i18n keys fail to compile.
 */
export type MutationFeedbackMeta = {
  /** i18n key shown as a success toast. Omit for silent successes. */
  successMessage?: TranslationKey
  /** i18n key prefixed to the error's own message in the error toast. Default: the error's message alone. */
  errorMessage?: TranslationKey
  /** The caller reports the error itself (e.g. in a dialog or next to a row), so no error toast. */
  silentError?: boolean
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
export function createMutationFeedback(toast: FeedbackToast, translate: (key: TranslationKey) => string) {
  return {
    onSuccess(meta: MutationMeta | undefined) {
      if (meta?.successMessage) toast.success(translate(meta.successMessage))
    },
    onError(error: unknown, meta: MutationMeta | undefined) {
      if (meta?.silentError) return
      if (meta?.inlineFieldErrors && hasFieldErrors(error)) return
      const detail = error instanceof Error && error.message ? error.message : translate('errors.generic')
      toast.error(meta?.errorMessage ? `${translate(meta.errorMessage)} ${detail}` : detail)
    },
  }
}

/**
 * Toast meta for a mutation: the success message plus how errors are reported. Typed
 * against the i18n keys, so it is also safe for meta built outside `useMutation`.
 */
export function mutationMeta(
  successMessage?: TranslationKey,
  errors: Omit<MutationFeedbackMeta, 'successMessage'> = {},
): MutationFeedbackMeta {
  return successMessage ? { successMessage, ...errors } : { ...errors }
}

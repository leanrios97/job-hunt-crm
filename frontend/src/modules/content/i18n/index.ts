import i18n, { type i18n as I18n } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
// The app's i18n instance must be initialized before bundles are added to it.
import '../../../shared/i18n'
import es from './es.json'

/** The i18next namespace of the module: its keys never mix with the app's. */
export const CONTENT_NS = 'content'

/** Module-local resources. Spanish only: the module ships no English text. */
export const contentResources = { es } as const

/**
 * Adds the module's texts to an i18next instance (idempotent). English falls back to the same
 * Spanish text, so the UI never shows raw keys in an English session.
 */
export function registerContentI18n(instance: I18n = i18n): void {
  for (const lng of ['es', 'en']) {
    if (!instance.hasResourceBundle(lng, CONTENT_NS)) instance.addResourceBundle(lng, CONTENT_NS, es, true, false)
  }
}

// Registered as soon as any page of the module loads; the integration step needs no call.
registerContentI18n()

export type ContentT = (key: string, options?: Record<string, unknown>) => string

/** Translator for the module's namespace (untyped: the app's key types cover only its own resources). */
export function useContentT(): ContentT {
  const { i18n: instance } = useTranslation()
  const language = instance.language
  return useMemo(() => (instance as unknown as LooseI18n).getFixedT(language, CONTENT_NS), [instance, language])
}

/** Translates outside React (toasts raised from callbacks). */
export function translate(key: string, options: Record<string, unknown> = {}): string {
  return (i18n.t as unknown as ContentT)(key, { ns: CONTENT_NS, ...options })
}

/** The part of i18next used here, without the app's key types (they cover only its own resources). */
interface LooseI18n {
  getFixedT: (lng: string, ns: string) => ContentT
}

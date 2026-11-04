import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import es from './locales/es.json'

export type { TranslationKey } from './keys'

export const LANGUAGES = ['es', 'en'] as const
export type Language = (typeof LANGUAGES)[number]
export const DEFAULT_LANGUAGE: Language = 'es'
export const STORAGE_KEY = 'job-hunt-crm.language'

// Regional locales: es-AR, and day-first en-GB for English (never US month-first).
const LOCALES: Record<Language, string> = { es: 'es-AR', en: 'en-GB' }

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** Intl locale for a UI or CV language (defaults to the active UI language). */
export function localeFor(lng: string = i18n.resolvedLanguage ?? DEFAULT_LANGUAGE): string {
  const base = lng.slice(0, 2)
  return isLanguage(base) ? LOCALES[base] : LOCALES[DEFAULT_LANGUAGE]
}

/** Stored choice when valid, otherwise Spanish. Storage can be blocked, so every access is guarded. */
export function detectInitialLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isLanguage(stored)) return stored
  } catch {
    // Private mode or blocked storage: fall through to the default.
  }
  return DEFAULT_LANGUAGE
}

function applyLanguage(lng: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = localeFor(lng)
  try {
    localStorage.setItem(STORAGE_KEY, lng)
  } catch {
    // Persisting is a convenience; the UI still switches without it.
  }
}

export const resources = { en: { translation: en }, es: { translation: es } } as const

void i18n.use(initReactI18next).init({
  resources,
  lng: detectInitialLanguage(),
  fallbackLng: 'en',
  supportedLngs: [...LANGUAGES],
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
})

if (typeof document !== 'undefined') document.documentElement.lang = localeFor(i18n.language)
i18n.on('languageChanged', applyLanguage)

export default i18n

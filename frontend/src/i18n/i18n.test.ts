import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n, { STORAGE_KEY, detectInitialLanguage, localeFor } from '.'

describe('detectInitialLanguage', () => {
  afterEach(() => vi.restoreAllMocks())

  it('defaults to Spanish when nothing is stored', () => {
    expect(detectInitialLanguage()).toBe('es')
  })

  it('uses a stored supported language', () => {
    localStorage.setItem(STORAGE_KEY, 'en')
    expect(detectInitialLanguage()).toBe('en')
  })

  it('ignores unsupported stored values', () => {
    localStorage.setItem(STORAGE_KEY, 'fr')
    expect(detectInitialLanguage()).toBe('es')
  })

  it('falls back to Spanish when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(detectInitialLanguage()).toBe('es')
  })
})

describe('language changes', () => {
  it('persist the choice and set <html lang> to the regional locale', async () => {
    await i18n.changeLanguage('es')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('es')
    expect(document.documentElement.lang).toBe('es-AR')
    await i18n.changeLanguage('en')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en-GB')
  })

  it('maps languages to Intl locales', () => {
    expect(localeFor('es')).toBe('es-AR')
    expect(localeFor('en')).toBe('en-GB')
  })
})

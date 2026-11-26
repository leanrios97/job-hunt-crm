import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY, applyTheme, currentTheme, storedTheme } from './theme'

function mockPrefersDark(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('dark') ? dark : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
}

beforeEach(() => document.documentElement.removeAttribute('data-theme'))
afterEach(() => vi.unstubAllGlobals())

describe('theme', () => {
  it('has no stored theme until the user picks one', () => {
    expect(storedTheme()).toBeNull()
  })

  it('ignores a stored value that is not a theme', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia')
    expect(storedTheme()).toBeNull()
  })

  it('follows the system preference while nothing is stored', () => {
    mockPrefersDark(true)
    expect(currentTheme()).toBe('dark')
    mockPrefersDark(false)
    expect(currentTheme()).toBe('light')
  })

  it('applies a theme to <html> and persists it as a plain string', () => {
    mockPrefersDark(false)
    applyTheme('dark')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    // The pre-paint script in index.html reads the raw value, so it must not be JSON-encoded.
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(currentTheme()).toBe('dark')
  })

  it('lets an explicit choice win over the system preference', () => {
    mockPrefersDark(true)
    applyTheme('light')
    expect(currentTheme()).toBe('light')
  })

  it('still applies the theme when storage is blocked', () => {
    mockPrefersDark(false)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    applyTheme('dark')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    setItem.mockRestore()
  })
})

/**
 * Light/dark theme. The choice lives on `<html data-theme>`; with no attribute the CSS follows
 * `prefers-color-scheme`. `public/theme-init.js` applies the stored value before first paint, so
 * the key and the raw (not JSON-encoded) value format must stay in sync with that script.
 */
export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'jhc-theme'

const isTheme = (value: unknown): value is Theme => value === 'light' || value === 'dark'

/** The theme the user picked explicitly, or null when following the system. */
export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY)
    return isTheme(value) ? value : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** The theme currently painted: the `<html>` attribute, else the system preference. */
export function currentTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-theme')
  return isTheme(attr) ? attr : systemTheme()
}

/** Paints `theme` and remembers it for the next visit. */
export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Persisting is a convenience; the theme still applies for this visit.
  }
}

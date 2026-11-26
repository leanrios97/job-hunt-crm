/**
 * Light/dark theme. `<html data-theme>` is the single switch (the dark tokens are defined only
 * under it): `public/theme-init.js` always sets it before first paint, from the stored choice or
 * the system preference, so the key and the raw (not JSON-encoded) value format must stay in
 * sync with that script.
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

/** Paints `theme` without remembering it (following the system preference). */
export function paintTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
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

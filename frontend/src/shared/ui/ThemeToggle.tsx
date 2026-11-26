import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { applyTheme, currentTheme, storedTheme, type Theme } from '../lib/theme'

/** Top-bar toggle between light and dark; pressed means dark mode is on. */
export function ThemeToggle() {
  const { t } = useTranslation()
  const [theme, setTheme] = useState<Theme>(currentTheme)

  // While the user has not picked a theme, follow live changes of the system preference.
  useEffect(() => {
    let query: MediaQueryList
    try {
      query = window.matchMedia('(prefers-color-scheme: dark)')
    } catch {
      return
    }
    const onChange = () => {
      if (!storedTheme()) setTheme(currentTheme())
    }
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [])

  const dark = theme === 'dark'
  function toggle() {
    const next: Theme = dark ? 'light' : 'dark'
    applyTheme(next)
    setTheme(next)
  }

  return (
    <button
      type="button"
      aria-pressed={dark}
      aria-label={t('nav.darkMode')}
      title={dark ? t('nav.toLightMode') : t('nav.toDarkMode')}
      onClick={toggle}
      className="icon-btn"
    >
      <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
        {dark ? (
          <>
            <circle cx="10" cy="10" r="3.6" />
            <path
              strokeLinecap="round"
              d="M10 1.8v2.2M10 16v2.2M1.8 10h2.2M16 10h2.2M4.2 4.2l1.6 1.6M14.2 14.2l1.6 1.6M4.2 15.8l1.6-1.6M14.2 5.8l1.6-1.6"
            />
          </>
        ) : (
          <path strokeLinejoin="round" d="M16.5 12.4A7 7 0 0 1 7.6 3.5a7 7 0 1 0 8.9 8.9z" />
        )}
      </svg>
    </button>
  )
}

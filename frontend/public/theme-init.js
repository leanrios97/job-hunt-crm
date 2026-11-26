// Applies the stored theme before first paint so dark-mode users never see a light flash.
// A plain file (not inline) because the CSP only allows same-origin scripts. Key and raw value
// format must match src/shared/lib/theme.ts. Without a stored value the CSS follows
// prefers-color-scheme.
;(function () {
  try {
    var theme = localStorage.getItem('jhc-theme')
    if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme)
  } catch {
    // Storage unavailable: fall back to prefers-color-scheme.
  }
})()

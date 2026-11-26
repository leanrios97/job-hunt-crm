// Applies the theme before first paint so dark-mode users never see a light flash.
// It ALWAYS sets data-theme on <html>: the stored choice, else the system preference, else
// light. The dark tokens live only under [data-theme='dark'] (src/styles/tokens.css), so this
// attribute is the single switch. A plain file (not inline) because the CSP only allows
// same-origin scripts. Key and raw value format must match src/shared/lib/theme.ts.
;(function () {
  var theme = null
  try {
    theme = localStorage.getItem('jhc-theme')
  } catch {
    // Storage unavailable: follow the system.
  }
  if (theme !== 'light' && theme !== 'dark') {
    try {
      theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    } catch {
      theme = 'light'
    }
  }
  document.documentElement.setAttribute('data-theme', theme)
})()

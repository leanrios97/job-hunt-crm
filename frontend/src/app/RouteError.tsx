import { useEffect, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useRouteError } from 'react-router'
import { isChunkLoadError, tryChunkReload } from './chunkReload'

const reloadPage = () => window.location.reload()
const isOnline = () => navigator.onLine

/** Re-renders on connectivity changes, so the offline message goes away once back online. */
function subscribeToConnectivity(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/**
 * Router error element: a friendly message instead of React Router's developer screen.
 * A missing page chunk (the tab predates a deploy) reloads once by itself to get the new
 * build, unless the browser is offline, where reloading would only fail again.
 */
export function RouteError({ reload = reloadPage, online = isOnline }: { reload?: () => void; online?: () => boolean }) {
  const { t } = useTranslation()
  const error = useRouteError()
  const outdated = isChunkLoadError(error)
  const offline = !useSyncExternalStore(subscribeToConnectivity, online)

  useEffect(() => {
    console.error(error)
    if (!outdated) return
    try {
      tryChunkReload({ storage: sessionStorage, now: Date.now(), reload, online: online() })
    } catch {
      // sessionStorage itself can throw on access; the button still works.
    }
  }, [error, outdated, reload, online])

  const message = offline ? t('errors.boundary.offline') : outdated ? t('errors.boundary.newVersion') : t('errors.boundary.body')

  return (
    // A div, not <main>: inside the Layout it renders in the page's own <main>.
    <div className="card mx-auto mt-6 max-w-xl px-6 py-12 text-center">
      <h1 className="page-title">{t('errors.boundary.title')}</h1>
      <p className="mt-2 text-ink-2">{message}</p>
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" className="btn btn-primary" onClick={reload}>
          {t('errors.boundary.reload')}
        </button>
        <Link to="/" className="btn">
          {t('errors.boundary.home')}
        </Link>
      </div>
    </div>
  )
}

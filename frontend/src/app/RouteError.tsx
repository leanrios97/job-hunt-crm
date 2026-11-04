import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useRouteError } from 'react-router'
import { isChunkLoadError, tryChunkReload } from './chunkReload'

const reloadPage = () => window.location.reload()

/**
 * Router error element: a friendly message instead of React Router's developer screen.
 * A missing page chunk (the tab predates a deploy) reloads once by itself to get the new build.
 */
export function RouteError({ reload = reloadPage }: { reload?: () => void }) {
  const { t } = useTranslation()
  const error = useRouteError()
  const outdated = isChunkLoadError(error)

  useEffect(() => {
    console.error(error)
    if (!outdated) return
    try {
      tryChunkReload({ storage: sessionStorage, now: Date.now(), reload })
    } catch {
      // sessionStorage itself can throw on access; the button still works.
    }
  }, [error, outdated, reload])

  return (
    <main className="mx-auto mt-24 max-w-md px-4 text-center">
      <h1 className="page-title">{t('errors.boundary.title')}</h1>
      <p className="mt-2 text-slate-600">{outdated ? t('errors.boundary.newVersion') : t('errors.boundary.body')}</p>
      <button type="button" className="btn btn-primary mt-4" onClick={reload}>
        {t('errors.boundary.reload')}
      </button>
    </main>
  )
}

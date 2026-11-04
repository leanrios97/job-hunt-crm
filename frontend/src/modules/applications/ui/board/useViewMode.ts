import { useSearchParams } from 'react-router'
import { readStorage, writeStorage } from '../../../../shared/lib'

export const VIEW_STORAGE_KEY = 'job-hunt-crm.applications.view'
export const VIEW_PARAM = 'view'

export type ViewMode = 'table' | 'board'

const isViewMode = (value: unknown): value is ViewMode => value === 'table' || value === 'board'

/**
 * Applications view (table or board). The URL wins so links are shareable;
 * otherwise the last choice stored in this browser is used.
 */
export function useViewMode(): [ViewMode, (view: ViewMode) => void] {
  const [params, setParams] = useSearchParams()
  const fromUrl = params.get(VIEW_PARAM)
  const stored = readStorage<unknown>(VIEW_STORAGE_KEY, 'table')
  const view: ViewMode = isViewMode(fromUrl) ? fromUrl : isViewMode(stored) ? stored : 'table'

  const setView = (next: ViewMode) => {
    writeStorage(VIEW_STORAGE_KEY, next)
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        out.set(VIEW_PARAM, next)
        return out
      },
      { replace: true },
    )
  }
  return [view, setView]
}

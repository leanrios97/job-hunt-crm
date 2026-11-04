import { lazy, Suspense, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import type { QueryValue } from '../../../../shared/lib'
import { CardSkeleton, ErrorBoundary } from '../../../../shared/ui'

type BoardProps = { filters: Record<string, QueryValue> }
type BoardLoader = () => Promise<{ default: ComponentType<BoardProps> }>

// The board (and @dnd-kit) loads only when it is shown, so pages that embed this module's
// table or badges (the dashboard, company and contact pages) do not download it.
const importBoard: BoardLoader = () => import('../board/ApplicationsBoard').then((m) => ({ default: m.ApplicationsBoard }))

interface LazyBoardProps extends BoardProps {
  /** Leaves the board for the table, which needs no extra chunk. */
  onSwitchToTable: () => void
  /** The chunk import; tests pass a failing one. */
  load?: BoardLoader
}

/**
 * The board, loaded on demand. If its chunk fails (offline, a deploy removed it) the rest
 * of the page stays usable: the fallback offers the table or another try. React.lazy keeps
 * a rejected import forever, so a retry builds a new lazy component.
 */
export function LazyBoard({ filters, onSwitchToTable, load = importBoard }: LazyBoardProps) {
  const { t } = useTranslation()
  const [Board, setBoard] = useState(() => lazy(load))

  return (
    <ErrorBoundary
      fallback={(reset) => (
        <div role="alert" className="card flex flex-wrap items-center gap-3 p-4">
          <p className="flex-1 text-sm text-slate-700">{t('applications.view.boardFailed')}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setBoard(() => lazy(load))
              reset()
            }}
          >
            {t('applications.view.retry')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSwitchToTable()
              reset()
            }}
          >
            {t('applications.view.switchToTable')}
          </button>
        </div>
      )}
    >
      <Suspense fallback={<CardSkeleton count={4} />}>
        <Board filters={filters} />
      </Suspense>
    </ErrorBoundary>
  )
}

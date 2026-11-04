import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { StatusChoice } from '../../../../api/types'
import { selectableOptions } from '../../../../i18n/choices'
import { useMoveApplication } from '../../hooks'
import { shownStatus } from '../../model/status'
import type { JobApplication } from '../../model/types'

/**
 * Changes the status in place. Reuses the board's move (PATCH status), so the backend
 * validates the catalog value and records the timeline note; the application's reads and
 * its dependents refresh afterwards, which updates the badge and the timeline.
 */
export function StatusSelect({ app, statuses }: { app: JobApplication; statuses: StatusChoice[] }) {
  const { t } = useTranslation()
  const id = useId()
  const move = useMoveApplication()
  const options = selectableOptions(statuses, app.status)
  const value = shownStatus(app.status, move.isPending ? move.variables : undefined)

  return (
    <div className="mb-3 border-b border-slate-100 pb-3">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-500">
        {t('common.status')}
      </label>
      <select
        id={id}
        className="input"
        value={value}
        disabled={move.isPending || options.length === 0}
        onChange={(e) => {
          const status = e.target.value
          if (status && status !== app.status) move.mutate({ id: app.id, status, title: app.position_title })
        }}
      >
        {options.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </div>
  )
}

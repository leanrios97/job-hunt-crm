import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Empty, ErrorMessage, Loading } from '../../../../shared/ui'
import { useContentT } from '../../i18n'

interface QueryStateProps<T> {
  query: UseQueryResult<T>
  /** True when the loaded data has nothing to list. */
  isEmpty?: (data: T) => boolean
  empty?: ReactNode
  children: (data: T) => ReactNode
}

/** The three states every read needs besides the data: loading, error (with retry) and empty. */
export function QueryState<T>({ query, isEmpty, empty, children }: QueryStateProps<T>) {
  const t = useContentT()
  if (query.isPending) return <Loading label={t('common.loading')} />
  if (query.isError) {
    return (
      <div className="space-y-2 py-2">
        <ErrorMessage error={query.error} />
        <button type="button" className="btn" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }
  if (isEmpty?.(query.data)) return <Empty>{empty}</Empty>
  return <>{children(query.data)}</>
}

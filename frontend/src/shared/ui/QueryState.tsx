import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorMessage, Loading } from './StatusMessages'

interface QueryStateProps<T> {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
  /** Shown while the first load is pending (also when it is paused offline). */
  loading?: ReactNode
}

/**
 * A read's states besides the data: loading and error with retry. A page built on it never
 * renders blank (pending with no data, or paused offline with no error yet).
 */
export function QueryState<T>({ query, children, loading }: QueryStateProps<T>) {
  const { t } = useTranslation()
  if (query.isError)
    return (
      <div className="space-y-2 py-2">
        <ErrorMessage error={query.error} />
        <button type="button" className="btn" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </button>
      </div>
    )
  if (query.isPending || query.data === undefined) return <>{loading ?? <Loading />}</>
  return <>{children(query.data)}</>
}

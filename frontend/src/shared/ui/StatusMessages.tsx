import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton, SkeletonRegion } from './Skeleton'

/** A generic loading placeholder: a few skeleton lines, announced as "Loading…". */
export function Loading({ label }: { label?: string }) {
  return (
    <SkeletonRegion label={label} className="space-y-3 px-1 py-5">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-3 w-4/5" />
      <Skeleton className="h-3 w-3/5" />
    </SkeletonRegion>
  )
}

export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation()
  if (!error) return null
  const message = error instanceof Error ? error.message : t('errors.generic')
  return (
    <p role="alert" className="rounded-ctl border border-[color-mix(in_srgb,var(--danger)_35%,transparent)] bg-danger-soft px-3 py-2 text-sm text-danger">
      {message}
    </p>
  )
}

/**
 * A one-line note where a list inside a larger page has nothing yet and its add control is
 * already on screen (a profile section, a filtered table). For a page or list that is empty
 * as a whole and needs its first record, use EmptyState instead.
 */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-ink-2">{children}</p>
}

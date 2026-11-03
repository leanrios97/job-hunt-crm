import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** One placeholder block. Decorative: the surrounding SkeletonRegion announces the loading. */
export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  // Pulses only when motion is allowed (prefers-reduced-motion keeps it static).
  return <span aria-hidden="true" className={`block rounded bg-slate-200 motion-safe:animate-pulse ${className}`} />
}

/** A busy container with a visually hidden "Loading…" status for screen readers. */
export function SkeletonRegion({ label, className = '', children }: { label?: string; className?: string; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div data-testid="skeleton" aria-busy="true" className={className}>
      <span role="status" className="sr-only">
        {label ?? t('common.loading')}
      </span>
      {children}
    </div>
  )
}

/** Placeholder for a list table: a header row and `rows` rows of `columns` cells. */
export function TableSkeleton({ rows = 6, columns = 4, label }: { rows?: number; columns?: number; label?: string }) {
  const cells = Array.from({ length: columns })
  return (
    <SkeletonRegion label={label} className="divide-y divide-slate-100">
      <div className="flex gap-4 bg-slate-50 px-3 py-2.5">
        {cells.map((_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} data-testid="skeleton-row" className="flex gap-4 px-3 py-3">
          {cells.map((_, c) => (
            <Skeleton key={c} className={`h-4 flex-1 ${c === 0 ? 'max-w-64' : ''}`} />
          ))}
        </div>
      ))}
    </SkeletonRegion>
  )
}

function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div data-testid="skeleton-card" className="card">
      <div className="card-title">
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="space-y-2.5 p-4">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} className={`h-4 ${i === lines - 1 ? 'w-2/3' : 'w-full'}`} />
        ))}
      </div>
    </div>
  )
}

/** Placeholder for a detail page: title and action buttons, then a two-column grid of cards. */
export function DetailSkeleton({ label }: { label?: string }) {
  return (
    <SkeletonRegion label={label}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-6 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-8 w-16" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonCard lines={5} />
        <SkeletonCard lines={4} />
      </div>
    </SkeletonRegion>
  )
}

/** Placeholder for dashboard-style card grids. */
export function CardSkeleton({ count = 4, label }: { count?: number; label?: string }) {
  return (
    <SkeletonRegion label={label} className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </SkeletonRegion>
  )
}

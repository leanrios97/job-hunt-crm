import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Choice } from '../api/types'

interface FieldProps {
  label: string
  hint?: string
  error?: string
  className?: string
}

function describedBy(id: string, hint?: string, error?: string) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
}

function FieldMeta({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  return (
    <>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  )
}

export function TextField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input id={id} className="input" aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props} />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

export function TextAreaField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <textarea id={id} className="input" aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props} />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

export function SelectField({
  label,
  hint,
  error,
  className,
  options,
  emptyLabel,
  ...props
}: FieldProps &
  SelectHTMLAttributes<HTMLSelectElement> & { options: Choice[]; emptyLabel?: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <select id={id} className="input" aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props}>
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

export function PageHeader({ title, actions, back }: { title: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && (
          <Link to={back.to} className="btn-link text-xs">
            ← {back.label}
          </Link>
        )}
        <h1 className="page-title">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <div className="card-title flex items-center justify-between gap-2">
          <h2>{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  )
}

export function Loading({ label }: { label?: string }) {
  const { t } = useTranslation()
  return (
    <p role="status" className="py-6 text-center text-slate-500">
      {label ?? t('common.loading')}
    </p>
  )
}

export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation()
  if (!error) return null
  const message = error instanceof Error ? error.message : t('errors.generic')
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {message}
    </p>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-slate-500">{children}</p>
}

export function Pagination({ page, count, pageSize = 25, onPage }: { page: number; count: number; pageSize?: number; onPage: (p: number) => void }) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil(count / pageSize))
  return (
    <nav aria-label={t('pagination.label')} className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-600">
      <span>{t('pagination.results', { count })}</span>
      <span className="flex items-center gap-2">
        <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t('pagination.previous')}
        </button>
        <span>{t('pagination.pageOf', { page, pages })}</span>
        <button type="button" className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          {t('pagination.next')}
        </button>
      </span>
    </nav>
  )
}

export function SortHeader({ label, field, ordering, onSort }: { label: string; field: string; ordering: string; onSort: (field: string) => void }) {
  const active = ordering === field ? 'ascending' : ordering === `-${field}` ? 'descending' : 'none'
  return (
    <th aria-sort={active}>
      <button type="button" className="inline-flex cursor-pointer items-center gap-1 uppercase" onClick={() => onSort(field)}>
        {label}
        <span aria-hidden="true" className="text-slate-400">
          {active === 'ascending' ? '▲' : active === 'descending' ? '▼' : '↕'}
        </span>
      </button>
    </th>
  )
}

import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ParametersForm } from '../model/parameters'

/** What every editable section of the search form receives: the form, how to change it and the API's field errors. */
export interface FormSectionProps {
  form: ParametersForm
  patch: (changes: Partial<ParametersForm>) => void
  errors: Record<string, string>
}

interface Props {
  title: string
  help: string
  /** Editable here, or protected by the server (read-only). */
  kind: 'editable' | 'protected'
  children: ReactNode
}

/** One labelled block of the search parameters, saying whether its values can be changed here. */
export function ParameterSection({ title, help, kind, children }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const editable = kind === 'editable'
  return (
    <section aria-labelledby={id} className="space-y-4 rounded-md border border-slate-200 p-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={id} className="text-sm font-semibold text-slate-900">
            {title}
          </h3>
          <span
            className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ${
              editable ? 'bg-sky-50 text-sky-900 ring-sky-200' : 'bg-slate-100 text-slate-700 ring-slate-300'
            }`}
          >
            {editable ? t('opportunities.params.editable') : t('opportunities.params.protected')}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-600">{help}</p>
      </div>
      {children}
    </section>
  )
}

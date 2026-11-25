import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Language } from '../../shared/i18n'
import { ArgentinaFlag, UsaFlag } from './Flags'

// Each option is named in its own language so it is recognizable whatever the UI language is.
const OPTIONS: { lng: Language; name: string; flag: ReactNode }[] = [
  { lng: 'es', name: 'Español', flag: <ArgentinaFlag /> },
  { lng: 'en', name: 'English', flag: <UsaFlag /> },
]

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  const current = i18n.resolvedLanguage

  return (
    <div role="group" aria-label={t('nav.language')} className="flex items-center gap-1">
      {OPTIONS.map((o) => {
        const active = current === o.lng
        return (
          <button
            key={o.lng}
            type="button"
            lang={o.lng}
            title={o.name}
            aria-pressed={active}
            onClick={() => void i18n.changeLanguage(o.lng)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium ring-1 ring-inset ${
              active ? 'bg-sky-50 text-sky-800 ring-sky-300' : 'text-slate-600 ring-transparent hover:bg-slate-100'
            }`}
          >
            <span className="overflow-hidden rounded-sm shadow-[0_0_0_1px_rgb(0_0_0/0.1)]">{o.flag}</span>
            <span aria-hidden="true">{o.lng.toUpperCase()}</span>
            <span className="sr-only">{o.name}</span>
          </button>
        )
      })}
    </div>
  )
}

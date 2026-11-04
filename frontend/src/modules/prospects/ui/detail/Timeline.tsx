import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Id } from '../../../../shared/api'
import { formatDate } from '../../../../shared/lib'
import { Empty } from '../../../../shared/ui'
import { useProspectEvents } from '../../hooks'
import type { ProspectEventType } from '../../model/types'

// Timeline dot per event type (full class strings so Tailwind keeps them).
const EVENT_TONE: Partial<Record<ProspectEventType, string>> = {
  sent: 'bg-sky-600',
  follow_up: 'bg-indigo-600',
  reply: 'bg-teal-600',
  call: 'bg-emerald-600',
  converted: 'bg-emerald-600',
  closed: 'bg-zinc-500',
}

export function Timeline({ prospectId }: { prospectId: Id }) {
  const { t } = useTranslation()
  const { data: events } = useProspectEvents(prospectId)
  if (!events?.length) return <Empty>{t('prospects.noEvents')}</Empty>
  return (
    <ol className="relative mt-5 space-y-3 border-l border-slate-200 pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-2 ring-white ${EVENT_TONE[e.event_type] ?? 'bg-slate-400'}`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <time dateTime={e.date} className="text-xs text-slate-500">
              {formatDate(e.date)}
            </time>
            <span className="font-medium">{t(`prospects.eventTypes.${e.event_type}`)}</span>
            {e.contact_name && (
              <span className="text-slate-600">
                {t('events.with')}{' '}
                <Link className="btn-link" to={`/contacts/${e.contact}`}>
                  {e.contact_name}
                </Link>
              </span>
            )}
          </div>
          {e.description && <p className="mt-0.5 whitespace-pre-line text-slate-700">{e.description}</p>}
        </li>
      ))}
    </ol>
  )
}

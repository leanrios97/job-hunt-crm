import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Id } from '../../../../shared/api'
import { formatDate } from '../../../../shared/lib'
import { Empty } from '../../../../shared/ui'
import { useProspectEvents } from '../../hooks'
import type { ProspectEventType } from '../../model/types'

// Timeline dot per event type (full class strings so Tailwind keeps them).
const EVENT_TONE: Partial<Record<ProspectEventType, string>> = {
  sent: 'bg-accent',
  follow_up: 'bg-indigo-600',
  reply: 'bg-s-offer',
  call: 'bg-s-offer',
  converted: 'bg-s-offer',
  closed: 'bg-ink-3',
}

export function Timeline({ prospectId }: { prospectId: Id }) {
  const { t } = useTranslation()
  const { data: events } = useProspectEvents(prospectId)
  if (!events?.length) return <Empty>{t('prospects.noEvents')}</Empty>
  return (
    <ol className="relative mt-5 space-y-3 border-l border-line pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-2 ring-surface ${EVENT_TONE[e.event_type] ?? 'bg-ink-3'}`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <time dateTime={e.date} className="text-xs text-ink-3">
              {formatDate(e.date)}
            </time>
            <span className="font-medium">{t(`prospects.eventTypes.${e.event_type}`)}</span>
            {e.contact_name && (
              <span className="text-ink-2">
                {t('events.with')}{' '}
                <Link className="btn-link" to={`/contacts/${e.contact}`}>
                  {e.contact_name}
                </Link>
              </span>
            )}
          </div>
          {e.description && <p className="mt-0.5 whitespace-pre-line text-ink-2">{e.description}</p>}
        </li>
      ))}
    </ol>
  )
}

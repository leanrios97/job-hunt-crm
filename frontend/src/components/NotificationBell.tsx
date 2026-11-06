import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import {
  useDismissNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../api/hooks'
import type { AppNotification } from '../api/types'
import { prospectNextActionLabel, prospectWho } from '../modules/prospects'
import { formatDate } from '../lib/format'

const BADGE_MAX = 9

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-5 w-5" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
      />
    </svg>
  )
}

/** Navbar bell: stale applications, due next steps, due prospect follow-ups and new opportunities. */
export function NotificationBell() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  const { data } = useNotifications()
  const markRead = useMarkNotificationRead()
  const dismiss = useDismissNotification()
  const markAllRead = useMarkAllNotificationsRead()

  const notifications = data?.results ?? []
  const unread = data?.unread_count ?? 0

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // The server decides overdue/today against the user's time zone; never the browser
  // clock, so the bell always agrees with the indicators. reference_date is the due date.
  function when(n: AppNotification, flags: { next_action_overdue: boolean; next_action_due_today: boolean }) {
    if (flags.next_action_overdue) return t('notifications.overdueSince', { date: formatDate(n.reference_date) })
    if (flags.next_action_due_today) return t('notifications.dueToday')
    return t('notifications.dueOn', { date: formatDate(n.reference_date) })
  }

  function message(n: AppNotification) {
    if (n.kind === 'new_opportunities') return t('notifications.opportunitiesMessage', { count: n.count ?? 0 })
    if (n.kind === 'prospect_follow_up_due') {
      const who = prospectWho(n.prospect.contact_name, n.prospect.company_name)
      return t('notifications.prospectMessage', { action: prospectNextActionLabel(n.prospect.next_action), who, when: when(n, n.prospect) })
    }
    const { position_title: position, company_name: company } = n.application
    if (n.kind === 'next_action_due') {
      return t('notifications.nextActionMessage', { action: n.application.next_action, position, company, when: when(n, n.application) })
    }
    return t('notifications.staleMessage', { position, company, count: n.application.days_since_last_contact ?? 0 })
  }

  function target(n: AppNotification) {
    if (n.kind === 'new_opportunities') return { to: '/opportunities', title: t('notifications.opportunitiesTitle') }
    return n.kind === 'prospect_follow_up_due'
      ? { to: `/prospects/${n.prospect.id}`, title: prospectWho(n.prospect.contact_name, n.prospect.company_name) }
      : { to: `/applications/${n.application.id}`, title: `${n.application.position_title} @ ${n.application.company_name}` }
  }

  function openTarget(notification: AppNotification) {
    if (!notification.read_at) markRead.mutate(notification.id)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={unread ? t('notifications.labelUnread', { count: unread }) : t('notifications.label')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex items-center rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
      >
        <BellIcon />
        {unread > 0 && (
          <span
            data-testid="notification-badge"
            aria-hidden="true"
            className="absolute -right-1 -top-1 min-w-4 rounded-full bg-orange-600 px-1 text-center text-[10px] font-semibold leading-4 text-white"
          >
            {unread > BADGE_MAX ? `${BADGE_MAX}+` : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t('notifications.title')}
          className="absolute right-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-md border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
            <h2 className="text-sm font-semibold text-slate-800">{t('notifications.title')}</h2>
            <button
              type="button"
              disabled={unread === 0}
              onClick={() => markAllRead.mutate()}
              className="text-xs font-medium text-sky-700 hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline"
            >
              {t('notifications.markAllRead')}
            </button>
          </div>

          {notifications.length === 0 ? (
            <p className="px-3 py-4 text-sm text-slate-500">{t('notifications.empty')}</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {notifications.map((n) => {
                const { to, title } = target(n)
                return (
                  <li key={n.id} className={`flex items-start gap-2 px-3 py-2 ${n.read_at ? '' : 'bg-orange-50'}`}>
                    <Link
                      to={to}
                      onClick={() => openTarget(n)}
                      className={`flex-1 text-sm hover:underline ${n.read_at ? 'text-slate-600' : 'font-medium text-slate-900'}`}
                    >
                      {!n.read_at && <span className="sr-only">{t('notifications.unread')}: </span>}
                      {message(n)}
                    </Link>
                    <button
                      type="button"
                      aria-label={t('notifications.dismiss', { title })}
                      title={t('notifications.dismiss', { title })}
                      onClick={() => dismiss.mutate(n.id)}
                      className="rounded px-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

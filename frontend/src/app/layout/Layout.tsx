import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet } from 'react-router'
import { AssistantBubble } from '../../components/assistant/AssistantBubble'
import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { NotificationBell } from '../../components/NotificationBell'
import { Loading } from '../../shared/ui'

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

const NAV = [
  {
    to: '/',
    key: 'nav.dashboard',
    end: true,
    icon: (
      <>
        <rect x="3.75" y="3.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.75" y="3.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="3.75" y="13.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.75" y="13.75" width="6.5" height="6.5" rx="1.5" />
      </>
    ),
  },
  {
    to: '/metrics',
    key: 'nav.metrics',
    icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  },
  {
    to: '/applications',
    key: 'nav.applications',
    icon: (
      <>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7M3 12.5h18" />
      </>
    ),
  },
  {
    to: '/prospects',
    key: 'nav.prospects',
    // Paper plane: outreach sent to companies without a posting.
    icon: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />,
  },
  {
    to: '/companies',
    key: 'nav.companies',
    icon: <path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M9 7h3M9 11h3M9 15h3" />,
  },
  {
    to: '/contacts',
    key: 'nav.contacts',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6 6 0 0 1 3 5.5" />
      </>
    ),
  },
  {
    to: '/conversations',
    key: 'nav.conversations',
    // Two speech bubbles: the assistant chats.
    icon: <path d="M4 4h12v9H8l-4 3.5zM8 16v1h8l4 3.5V8h-4" />,
  },
  {
    to: '/profile',
    key: 'nav.profile',
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
  },
  {
    to: '/cv-variants',
    key: 'nav.cvVariants',
    icon: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />,
  },
  {
    to: '/settings',
    key: 'nav.settings',
    icon: (
      <>
        <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
        <circle cx="16" cy="6" r="2" />
        <circle cx="10" cy="12" r="2" />
        <circle cx="18" cy="18" r="2" />
      </>
    ),
  },
] as const

// `children` replaces the outlet, e.g. for the loading fallback on first load.
export function Layout({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const sidebarId = useId()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  function closeMenu() {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }

  // While the mobile drawer is open: move focus into it and let Escape close it.
  useEffect(() => {
    if (!menuOpen) return
    closeButtonRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-60 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t('common.skipToContent')}
      </a>

      {menuOpen && (
        <div
          data-testid="sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMenu}
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        />
      )}

      {/* Always visible on lg+; an off-canvas drawer below that. `invisible` keeps the
          closed drawer's links out of the tab order and the accessibility tree. */}
      <aside
        id={sidebarId}
        data-open={menuOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-slate-200 bg-white transition-[translate,visibility] duration-200 lg:visible lg:translate-x-0 ${
          menuOpen ? 'visible translate-x-0 max-lg:shadow-xl' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4">
          <span className="font-semibold text-sky-800">{t('common.appName')}</span>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label={t('nav.closeMenu')}
            onClick={closeMenu}
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <Icon>
              <path d="M6 6l12 12M18 6 6 18" />
            </Icon>
          </button>
        </div>
        <nav aria-label={t('nav.main')} className="flex-1 overflow-y-auto p-3">
          <ul className="space-y-1">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={'end' in item ? item.end : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium ${
                      isActive ? 'bg-sky-50 text-sky-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon>{item.icon}</Icon>
                  {t(item.key)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="lg:pl-60">
        {/* No overflow clipping here: the notification panel drops down out of this bar. */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex h-12 items-center gap-2 px-4">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={t('nav.openMenu')}
              aria-expanded={menuOpen}
              aria-controls={sidebarId}
              onClick={() => setMenuOpen(true)}
              className="-ml-1.5 rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Icon>
                <path d="M4 6h16M4 12h16M4 18h16" />
              </Icon>
            </button>
            <span className="font-semibold text-sky-800 lg:hidden" aria-hidden="true">
              {t('common.appName')}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <NotificationBell />
              <LanguageSwitcher />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-7xl px-4 py-5">
          {children ?? <Outlet />}
        </main>
        <AssistantBubble />
      </div>
    </div>
  )
}

// App chrome (sidebar + top bar) with a loading message, shown while the first page chunk is fetched.
export function LayoutFallback() {
  return (
    <Layout>
      <Loading />
    </Layout>
  )
}

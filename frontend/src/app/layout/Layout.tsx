import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { AssistantBubble } from '../../modules/assistant'
import { LanguageSwitcher } from './LanguageSwitcher'
import { NotificationBell } from '../../modules/notifications'
import { Loading, ThemeToggle } from '../../shared/ui'
import { Icon } from './Icon'
import { ModuleNavigation } from './ModuleNavigation'
import { Sidebar } from './Sidebar'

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
        <Sidebar onNavigate={() => setMenuOpen(false)} />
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
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-7xl px-4 py-5">
          <ModuleNavigation />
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

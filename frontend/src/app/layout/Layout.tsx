import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet } from 'react-router'
import { AssistantBubble } from '../../modules/assistant'
import { LanguageSwitcher } from './LanguageSwitcher'
import { NotificationBell } from '../../modules/notifications'
import { Loading, ThemeToggle } from '../../shared/ui'
import { Icon } from './Icon'
import { Sidebar } from './Sidebar'
import { StageStrip } from './StageStrip'

/** The monogram: three stacked bars narrowing like the funnel. */
function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 20 20">
        <rect x="1" y="3" width="18" height="3.4" rx="1.7" fill="var(--brand-bar-1)" />
        <rect x="4" y="8.3" width="12" height="3.4" rx="1.7" fill="var(--brand-bar-2)" />
        <rect x="7" y="13.6" width="6" height="3.4" rx="1.7" fill="var(--brand-bar-3)" />
      </svg>
    </span>
  )
}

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
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-ctl focus:bg-accent focus:px-4 focus:py-2.5 focus:font-semibold focus:text-accent-ink"
      >
        {t('common.skipToContent')}
      </a>

      {menuOpen && (
        <div
          data-testid="sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMenu}
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}

      {/* Always visible on lg+; an off-canvas drawer below that. `invisible` keeps the
          closed drawer's links out of the tab order and the accessibility tree. */}
      <aside
        id={sidebarId}
        data-open={menuOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[236px] flex-col border-r border-line bg-surface transition-[translate,visibility] duration-200 lg:visible lg:translate-x-0 ${
          menuOpen ? 'visible translate-x-0 max-lg:shadow-pop' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-4">
          <Link to="/" className="brand" onClick={() => setMenuOpen(false)}>
            <BrandMark />
            <span className="brand-name">{t('common.appName')}</span>
          </Link>
          <button ref={closeButtonRef} type="button" aria-label={t('nav.closeMenu')} onClick={closeMenu} className="icon-btn lg:hidden">
            <Icon>
              <path d="M6 6l12 12M18 6 6 18" />
            </Icon>
          </button>
        </div>
        <Sidebar onNavigate={() => setMenuOpen(false)} />
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[236px]">
        {/* No overflow clipping here: the notification panel drops down out of this bar. */}
        <div className="sticky top-0 z-30 border-b border-line bg-bg max-md:static print:hidden">
          <header className="flex items-center gap-1.5 px-[clamp(16px,2vw,28px)] py-2">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={t('nav.openMenu')}
              aria-expanded={menuOpen}
              aria-controls={sidebarId}
              onClick={() => setMenuOpen(true)}
              className="icon-btn -ml-1.5 lg:hidden"
            >
              <Icon>
                <path d="M4 6h16M4 12h16M4 18h16" />
              </Icon>
            </button>
            <span className="brand lg:hidden" aria-hidden="true">
              <BrandMark />
              <span className="brand-name max-[420px]:sr-only">{t('common.appName')}</span>
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <AssistantBubble />
              <NotificationBell />
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
          </header>
          <StageStrip />
        </div>
        <main id="main" tabIndex={-1} className="w-full max-w-[1720px] px-[clamp(16px,2vw,28px)] pt-6 pb-14 focus:outline-none">
          {children ?? <Outlet />}
        </main>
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

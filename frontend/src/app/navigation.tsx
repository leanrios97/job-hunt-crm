import type { ReactNode } from 'react'
import type { TranslationKey } from '../shared/i18n'

/** One sub-module route, shown as a tab inside its module. */
export interface SubModuleNav {
  to: string
  key: TranslationKey
  /** Match the path exactly (the dashboard at "/" would match every route otherwise). */
  end?: boolean
}

/** One sidebar entry. Its sub-modules become the module's tabs. */
export interface ModuleNav {
  id: string
  key: TranslationKey
  icon: ReactNode
  tabs: SubModuleNav[]
  /** Pinned at the bottom of the sidebar, below the other modules. */
  pinned?: boolean
}

/**
 * The single source of truth for the sidebar and the module tabs. URLs stay flat
 * (/applications, /prospects, ...): a module groups routes, it does not prefix them.
 */
export const MODULES: ModuleNav[] = [
  {
    id: 'home',
    key: 'nav.modules.home',
    icon: (
      <>
        <rect x="3.75" y="3.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.75" y="3.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="3.75" y="13.75" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.75" y="13.75" width="6.5" height="6.5" rx="1.5" />
      </>
    ),
    tabs: [
      { to: '/', key: 'nav.dashboard', end: true },
      { to: '/metrics', key: 'nav.metrics' },
    ],
  },
  {
    id: 'jobSearch',
    key: 'nav.modules.jobSearch',
    icon: (
      <>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7M3 12.5h18" />
      </>
    ),
    tabs: [
      { to: '/applications', key: 'nav.applications' },
      { to: '/prospects', key: 'nav.prospects' },
      // `end`: the dismissals dashboard lives under /opportunities/ and has its own tab.
      { to: '/opportunities', key: 'nav.opportunities', end: true },
      { to: '/opportunities/dismissals', key: 'nav.dismissals' },
    ],
  },
  {
    id: 'network',
    key: 'nav.modules.network',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6 6 0 0 1 3 5.5" />
      </>
    ),
    tabs: [
      { to: '/companies', key: 'nav.companies' },
      { to: '/contacts', key: 'nav.contacts' },
    ],
  },
  {
    id: 'content',
    key: 'nav.modules.content',
    // A pen over a page: content is written, planned and published.
    icon: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />,
    tabs: [
      { to: '/content', key: 'nav.content', end: true },
      { to: '/content/projects', key: 'nav.contentProjects' },
    ],
  },
  {
    id: 'assistant',
    key: 'nav.modules.assistant',
    // Two speech bubbles: the assistant chats.
    icon: <path d="M4 4h12v9H8l-4 3.5zM8 16v1h8l4 3.5V8h-4" />,
    tabs: [
      { to: '/conversations', key: 'nav.conversations' },
      { to: '/usage', key: 'nav.usage' },
    ],
  },
  {
    id: 'myCv',
    key: 'nav.modules.myCv',
    icon: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />,
    tabs: [
      // `end`: the interview lives under /profile/ and has its own tab.
      { to: '/profile', key: 'nav.profile', end: true },
      { to: '/profile/interview', key: 'nav.interview' },
      { to: '/cv-variants', key: 'nav.cvVariants' },
    ],
  },
  // Pinned at the bottom of the sidebar; its sections are tabs inside the page.
  {
    id: 'settings',
    pinned: true,
    key: 'nav.settings',
    icon: (
      <>
        <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
        <circle cx="16" cy="6" r="2" />
        <circle cx="10" cy="12" r="2" />
        <circle cx="18" cy="18" r="2" />
      </>
    ),
    tabs: [{ to: '/settings', key: 'nav.settings' }],
  },
]

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)

function belongsTo(tab: SubModuleNav, pathname: string) {
  const path = trimSlash(pathname)
  if (tab.end) return path === tab.to
  return path === tab.to || path.startsWith(`${tab.to}/`)
}

/** The module a path belongs to, counting detail and form pages of its sub-modules. */
export function findModule(pathname: string): ModuleNav | undefined {
  return MODULES.find((module) => module.tabs.some((tab) => belongsTo(tab, pathname)))
}

/** True on a sub-module's own list/index route, where the module tabs are shown. */
export function isModuleIndex(pathname: string): boolean {
  const path = trimSlash(pathname)
  return MODULES.some((module) => module.tabs.some((tab) => tab.to === path))
}

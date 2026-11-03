import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router'
import type { TranslationKey } from '../../shared/i18n/keys'
import { Icon } from './Icon'

interface NavItem {
  to: string
  key: TranslationKey
  icon: ReactNode
  /** Match the path exactly (the dashboard at "/" would match every route otherwise). */
  end?: boolean
}

interface NavSection {
  key: TranslationKey
  items: NavItem[]
}

const SECTIONS: NavSection[] = [
  {
    key: 'nav.sections.general',
    items: [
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
      { to: '/metrics', key: 'nav.metrics', icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
    ],
  },
  {
    key: 'nav.sections.jobSearch',
    items: [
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
      // Paper plane: outreach sent to companies without a posting.
      { to: '/prospects', key: 'nav.prospects', icon: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" /> },
    ],
  },
  {
    key: 'nav.sections.network',
    items: [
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
    ],
  },
  {
    key: 'nav.sections.assistant',
    items: [
      // Two speech bubbles: the assistant chats.
      { to: '/conversations', key: 'nav.conversations', icon: <path d="M4 4h12v9H8l-4 3.5zM8 16v1h8l4 3.5V8h-4" /> },
    ],
  },
  {
    key: 'nav.sections.myCv',
    items: [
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
    ],
  },
]

// Pinned below the sections, at the bottom of the sidebar.
const SETTINGS: NavItem = {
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
}

function NavItemLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const { t } = useTranslation()
  // NavLink sets aria-current="page" on the active link.
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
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
  )
}

function Section({ section, onNavigate }: { section: NavSection; onNavigate: () => void }) {
  const { t } = useTranslation()
  const headingId = useId()
  return (
    <div>
      <h2 id={headingId} className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
        {t(section.key)}
      </h2>
      <ul aria-labelledby={headingId} className="space-y-0.5">
        {section.items.map((item) => (
          <NavItemLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </ul>
    </div>
  )
}

/** The main navigation: labelled sections, with Settings pinned at the bottom. */
export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('nav.main')} className="flex flex-1 flex-col overflow-y-auto p-3">
      <div className="space-y-4">
        {SECTIONS.map((section) => (
          <Section key={section.key} section={section} onNavigate={onNavigate} />
        ))}
      </div>
      <ul data-pinned className="mt-auto border-t border-slate-200 pt-3">
        <NavItemLink item={SETTINGS} onNavigate={onNavigate} />
      </ul>
    </nav>
  )
}

import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router'
import { useOpportunitySummary } from '../../modules/opportunities'
import { MODULES, findModule, type ModuleNav } from '../navigation'
import { Icon } from './Icon'

function ModuleEntry({
  module,
  active,
  badge,
  onNavigate,
}: {
  module: ModuleNav
  active: boolean
  badge?: { count: number; label: string }
  onNavigate: () => void
}) {
  const { t } = useTranslation()
  const name = t(module.key)
  return (
    <li>
      <Link
        to={module.tabs[0].to}
        onClick={onNavigate}
        // Active on every page of the module (its tabs, details and forms), not just the first tab.
        aria-current={active ? 'page' : undefined}
        className="nav-mod"
      >
        <Icon>{module.icon}</Icon>
        {name}
        {badge && badge.count > 0 && (
          <>
            {/* The number is for the eye; screen readers get the words ("Búsqueda, 513 new..."). */}
            <span className="count-badge num" aria-hidden="true">
              {badge.count}
            </span>
            <span className="sr-only">, {badge.label}</span>
          </>
        )}
      </Link>
      {/* The current module's sub-modules: they replace the tabs that used to sit above each page. */}
      {active && module.tabs.length > 1 && (
        <ul className="nav-sub" aria-label={name}>
          {module.tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink to={tab.to} end={tab.end} onClick={onNavigate}>
                {t(tab.key)}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** The main navigation: one entry per module, with Settings pinned at the bottom. */
export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const current = findModule(pathname)?.id
  const pinned = MODULES.filter((m) => m.pinned)
  const modules = MODULES.filter((m) => !m.pinned)
  const newOpportunities = useOpportunitySummary().data?.counts?.new ?? 0
  const badges: Partial<Record<string, { count: number; label: string }>> = {
    jobSearch: { count: newOpportunities, label: t('nav.newOpportunities', { count: newOpportunities }) },
  }
  return (
    <nav aria-label={t('nav.main')} className="flex flex-1 flex-col overflow-y-auto px-3 pb-4">
      <ul className="space-y-0.5">
        {modules.map((module) => (
          <ModuleEntry
            key={module.id}
            module={module}
            active={module.id === current}
            badge={badges[module.id]}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
      <ul data-pinned className="mt-auto border-t border-line pt-2.5">
        {pinned.map((module) => (
          <ModuleEntry key={module.id} module={module} active={module.id === current} onNavigate={onNavigate} />
        ))}
      </ul>
    </nav>
  )
}

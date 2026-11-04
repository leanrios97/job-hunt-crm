import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { MODULES, findModule, type ModuleNav } from '../navigation'
import { Icon } from './Icon'

function ModuleLink({ module, active, onNavigate }: { module: ModuleNav; active: boolean; onNavigate: () => void }) {
  const { t } = useTranslation()
  return (
    <li>
      <Link
        to={module.tabs[0].to}
        onClick={onNavigate}
        // Active on every page of the module (its tabs, details and forms), not just the first tab.
        aria-current={active ? 'page' : undefined}
        className={`flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium ${
          active ? 'bg-sky-50 text-sky-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <Icon>{module.icon}</Icon>
        {t(module.key)}
      </Link>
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
  return (
    <nav aria-label={t('nav.main')} className="flex flex-1 flex-col overflow-y-auto p-3">
      <ul className="space-y-0.5">
        {modules.map((module) => (
          <ModuleLink key={module.id} module={module} active={module.id === current} onNavigate={onNavigate} />
        ))}
      </ul>
      <ul data-pinned className="mt-auto border-t border-slate-200 pt-3">
        {pinned.map((module) => (
          <ModuleLink key={module.id} module={module} active={module.id === current} onNavigate={onNavigate} />
        ))}
      </ul>
    </nav>
  )
}

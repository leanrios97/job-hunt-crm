import { NavLink } from 'react-router'

export interface ModuleTab {
  to: string
  label: string
  /** Match the path exactly (needed for "/", which prefixes every route). */
  end?: boolean
}

/**
 * Tabs that switch between the routes of one module. They are links, so this is a
 * navigation landmark with aria-current, not a WAI-ARIA tablist (use `Tabs` to split
 * one screen instead).
 */
export function ModuleTabs({ label, tabs }: { label: string; tabs: ModuleTab[] }) {
  return (
    <nav aria-label={label} className="mb-4 border-b border-slate-200">
      <ul className="flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `-mb-px block border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap ${
                  isActive ? 'border-sky-700 text-sky-800' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

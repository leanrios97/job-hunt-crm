import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { ModuleTabs } from '../../shared/ui'
import { findModule, isModuleIndex } from '../navigation'

/**
 * The current module's name and its sub-module tabs, above a list/index page. Detail and
 * form pages keep their own back link instead, and single-page modules show nothing.
 */
export function ModuleNavigation() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const module = findModule(pathname)
  if (!module || module.tabs.length < 2 || !isModuleIndex(pathname)) return null
  const label = t(module.key)
  return (
    <div data-module={module.id}>
      {/* The nav landmark carries the same name, so this visual heading is hidden from AT. */}
      <p aria-hidden="true" className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
        {label}
      </p>
      <ModuleTabs label={label} tabs={module.tabs.map((tab) => ({ to: tab.to, end: tab.end, label: t(tab.key) }))} />
    </div>
  )
}

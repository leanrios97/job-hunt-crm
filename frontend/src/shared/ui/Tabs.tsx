import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'

export interface TabItem {
  /** Stable id, also the value written to the URL. */
  id: string
  label: ReactNode
  content: ReactNode
}

interface TabsProps {
  /** Accessible name of the tablist. */
  label: string
  tabs: TabItem[]
  /** Query parameter holding the active tab (default `tab`), so tabs survive reloads and links. */
  param?: string
}

/**
 * WAI-ARIA tabs with automatic activation: arrow keys (wrapping), Home and End move and
 * select; only the active tab is in the tab order. The active tab lives in `?tab=`.
 */
export function Tabs({ label, tabs, param = 'tab' }: TabsProps) {
  const baseId = useId()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const requested = searchParams.get(param)
  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === requested),
  )
  const active = tabs[activeIndex]
  const tabId = (id: string) => `${baseId}-tab-${id}`
  const panelId = (id: string) => `${baseId}-panel-${id}`

  function select(index: number) {
    const next = tabs[index]
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.set(param, next.id)
        return params
      },
      { replace: true },
    )
    tabRefs.current[index]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = tabs.length - 1
    // Move from the tab that has focus; fall back to the selected one.
    const focused = tabRefs.current.findIndex((el) => el === event.target)
    const origin = focused === -1 ? activeIndex : focused
    const target =
      event.key === 'ArrowRight'
        ? (origin + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (origin - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (target === null) return
    event.preventDefault()
    select(target)
  }

  if (!active) return null

  return (
    <div>
      <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((tab, index) => {
          const selected = index === activeIndex
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el
              }}
              type="button"
              role="tab"
              id={tabId(tab.id)}
              aria-selected={selected}
              aria-controls={panelId(tab.id)}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(index)}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap ${
                selected ? 'border-sky-700 text-sky-800' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={panelId(active.id)} aria-labelledby={tabId(active.id)} tabIndex={0}>
        {active.content}
      </div>
    </div>
  )
}

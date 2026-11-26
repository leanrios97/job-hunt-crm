import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectGroup {
  label: string
  options: SelectOption[]
}

export type SelectItem = SelectOption | SelectGroup

/**
 * What `onChange` receives: shaped like a native change event's target, so call sites written
 * for a native select (`(e) => set(e.target.value)`) keep working unchanged.
 */
export interface SelectChangeEvent {
  target: { value: string; name: string }
  currentTarget: { value: string; name: string }
}

export interface SelectProps {
  value: string
  options: readonly SelectItem[]
  onChange?: (event: SelectChangeEvent) => void
  /** Same as `onChange`, with the value only. */
  onValueChange?: (value: string) => void
  /** Shown while `value` matches no option (e.g. ''). It is not an option itself. */
  placeholder?: string
  disabled?: boolean
  /** Submitted with a surrounding form through a hidden input. */
  name?: string
  required?: boolean
  id?: string
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  /** Looks enabled and stays focusable, but ignores choices (e.g. while a move is saving). */
  'aria-disabled'?: boolean
}

const isGroup = (item: SelectItem): item is SelectGroup => 'options' in item
const flatten = (items: readonly SelectItem[]) => items.flatMap((item) => (isGroup(item) ? item.options : [item]))
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const TYPEAHEAD_RESET_MS = 600
const PAGE_STEP = 10
/** Gap between the trigger and the popup, and the popup and the viewport edge. */
const GAP = 4
const EDGE = 8
const MAX_HEIGHT = 320

interface Placement {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxHeight: number
}

function place(trigger: HTMLElement): Placement {
  const rect = trigger.getBoundingClientRect()
  const viewportH = window.innerHeight
  const viewportW = window.innerWidth
  const below = viewportH - rect.bottom - GAP - EDGE
  const above = rect.top - GAP - EDGE
  // Open downwards unless the list would be cramped there and there is more room above.
  const up = below < Math.min(MAX_HEIGHT, 200) && above > below
  const minWidth = Math.min(rect.width, viewportW - EDGE * 2)
  const left = Math.max(EDGE, Math.min(rect.left, viewportW - EDGE - minWidth))
  return up
    ? { bottom: viewportH - rect.top + GAP, left, minWidth, maxHeight: Math.min(MAX_HEIGHT, above) }
    : { top: rect.bottom + GAP, left, minWidth, maxHeight: Math.min(MAX_HEIGHT, Math.max(below, 120)) }
}

/**
 * A select drawn with the design system (the native popup cannot be styled): the WAI-ARIA
 * select-only combobox. Focus stays on the trigger; the active option is announced through
 * `aria-activedescendant`. The list is portaled to <body> so dialogs and scroll containers
 * never clip it, and it flips above the trigger when there is no room below.
 *
 * Keys: Enter, Space, Alt+Down or ArrowUp/Down open; Up/Down, Home/End and PageUp/PageDown
 * move; typing jumps to a matching option; Enter (or Space, or Alt+Up) chooses; Escape closes
 * without leaving the dialog it sits in; Tab closes.
 */
export function Select({
  value,
  options,
  onChange,
  onValueChange,
  placeholder,
  disabled = false,
  name,
  required,
  id: idProp,
  className = '',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  'aria-disabled': ariaDisabled,
}: SelectProps) {
  const autoId = useId()
  const id = idProp ?? `select-${autoId}`
  const listId = `${id}-listbox`
  const optionId = (index: number) => `${id}-option-${index}`

  const flat = useMemo(() => flatten(options), [options])
  const selectedIndex = flat.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? flat[selectedIndex] : undefined

  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [placement, setPlacement] = useState<Placement | null>(null)
  // Set when a form submit found the required select empty; cleared once it holds a value.
  const [invalid, setInvalid] = useState(false)
  if (invalid && value !== '') setInvalid(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ text: '', at: 0 })

  const enabledIndexes = useMemo(() => flat.flatMap((o, i) => (o.disabled ? [] : [i])), [flat])
  const firstEnabled = enabledIndexes[0] ?? -1
  const lastEnabled = enabledIndexes.at(-1) ?? -1

  const choose = (index: number) => {
    const option = flat[index]
    if (!option || option.disabled || ariaDisabled) return
    if (option.value !== value) {
      const target = { value: option.value, name: name ?? '' }
      onChange?.({ target, currentTarget: target })
      onValueChange?.(option.value)
    }
  }

  const openList = useCallback(
    (at?: number) => {
      if (disabled) return
      setActive(at ?? (selectedIndex >= 0 && !flat[selectedIndex]?.disabled ? selectedIndex : firstEnabled))
      setOpen(true)
    },
    [disabled, selectedIndex, flat, firstEnabled],
  )

  const close = useCallback((refocus = true) => {
    setOpen(false)
    setPlacement(null)
    typeahead.current.text = ''
    // A trigger that just became disabled cannot take the focus back.
    if (refocus && !triggerRef.current?.disabled) triggerRef.current?.focus()
  }, [])

  // Disabled while open (e.g. a save started): the list goes away, adjusted during render so
  // it never shows for a frame, and the focus is left alone (the trigger cannot take it).
  if (disabled && open) {
    setOpen(false)
    setPlacement(null)
  }

  // Position the popup now and whenever the page scrolls or resizes under it. Scrolling inside
  // the list itself is the user browsing the options: it neither moves the popup nor re-renders.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const update = (event?: Event) => {
      if (event?.target instanceof Node && listRef.current?.contains(event.target)) return
      if (!triggerRef.current) return
      const next = place(triggerRef.current)
      setPlacement((prev) =>
        prev &&
        prev.top === next.top &&
        prev.bottom === next.bottom &&
        prev.left === next.left &&
        prev.minWidth === next.minWidth &&
        prev.maxHeight === next.maxHeight
          ? prev
          : next,
      )
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open])

  // A press outside both the trigger and the list closes it (the focus goes where the user clicked).
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return
      close(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, close])

  // Bring the active option into view when it changes (keyboard, type-ahead) and once the
  // opened list has its size. Never on scroll: that would undo the user's own scrolling.
  const placed = placement !== null
  useEffect(() => {
    if (!open || !placed || active < 0) return
    document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, placed, active, id])

  const step = (from: number, delta: number) => {
    if (!enabledIndexes.length) return -1
    const pos = enabledIndexes.indexOf(from)
    if (pos < 0) return delta > 0 ? firstEnabled : lastEnabled
    return enabledIndexes[Math.max(0, Math.min(enabledIndexes.length - 1, pos + delta))]
  }

  const matchTypeahead = (char: string, from: number) => {
    const now = Date.now()
    const state = typeahead.current
    state.text = now - state.at > TYPEAHEAD_RESET_MS ? char : state.text + char
    state.at = now
    const query = fold(state.text)
    // A repeated single letter cycles through the options starting with it.
    const cycling = query.length > 1 && [...query].every((c) => c === query[0])
    const needle = cycling ? query[0] : query
    const order = [...enabledIndexes.filter((i) => i > from), ...enabledIndexes.filter((i) => i <= from)]
    const startAt = cycling || query.length === 1 ? order : [...enabledIndexes.filter((i) => i >= from), ...enabledIndexes.filter((i) => i < from)]
    return startAt.find((i) => fold(flat[i].label).startsWith(needle)) ?? -1
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    const { key } = e
    const printable = key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey

    if (!open) {
      if (key === 'Enter' || key === ' ' || key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault()
        openList()
      } else if (key === 'Home' || key === 'End') {
        e.preventDefault()
        openList(key === 'Home' ? firstEnabled : lastEnabled)
      } else if (printable) {
        e.preventDefault()
        const match = matchTypeahead(key, selectedIndex)
        openList(match >= 0 ? match : undefined)
      }
      return
    }

    if (key === 'Escape') {
      // Close the list only: the dialog or drawer around the select stays open.
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (key === 'Tab') {
      close(false)
    } else if (key === 'Enter' || (key === 'ArrowUp' && e.altKey) || (key === ' ' && !typeahead.current.text)) {
      e.preventDefault()
      if (active >= 0) choose(active)
      close()
    } else if (key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => step(i, 1))
    } else if (key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => step(i, -1))
    } else if (key === 'Home') {
      e.preventDefault()
      setActive(firstEnabled)
    } else if (key === 'End') {
      e.preventDefault()
      setActive(lastEnabled)
    } else if (key === 'PageDown') {
      e.preventDefault()
      setActive((i) => step(i, PAGE_STEP))
    } else if (key === 'PageUp') {
      e.preventDefault()
      setActive((i) => step(i, -PAGE_STEP))
    } else if (printable) {
      e.preventDefault()
      const match = matchTypeahead(key, active)
      if (match >= 0) setActive(match)
    }
  }

  // Each top-level item's offset into `flat`, so grouped options keep their flat index.
  const offsets = options.reduce<number[]>((acc, _item, g) => {
    acc.push(g === 0 ? 0 : acc[g - 1] + (isGroup(options[g - 1]) ? (options[g - 1] as SelectGroup).options.length : 1))
    return acc
  }, [])

  const renderOption = (option: SelectOption, i: number) => {
    const isSelected = i === selectedIndex
    return (
      <div
        key={`${option.value}-${i}`}
        id={optionId(i)}
        role="option"
        aria-selected={isSelected}
        aria-disabled={option.disabled || undefined}
        data-value={option.value}
        data-active={i === active || undefined}
        className="select-option"
        // Keep the focus on the trigger while picking with the mouse.
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={() => !option.disabled && active !== i && setActive(i)}
        onClick={() => {
          if (option.disabled) return
          choose(i)
          close()
        }}
      >
        <span className="min-w-0 flex-1">{option.label}</span>
        {isSelected && (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
          </svg>
        )}
      </div>
    )
  }

  const popupStyle: CSSProperties | undefined = placement
    ? { top: placement.top, bottom: placement.bottom, left: placement.left, minWidth: placement.minWidth, maxHeight: placement.maxHeight }
    : undefined

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || ariaInvalid}
        aria-required={required || undefined}
        aria-disabled={ariaDisabled || undefined}
        data-value={value}
        // Mirrors a native select's .value (a type="button" never submits it; the hidden input does).
        value={value}
        disabled={disabled}
        className={`input select-trigger ${className}`}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
      >
        <span className={`select-value ${selected ? '' : 'is-placeholder'}`}>{selected?.label ?? placeholder ?? ' '}</span>
      </button>
      {(name !== undefined || required) && (
        // Carries the value into a form submit and the required check (a hidden input skips
        // validation). Invisible and out of the tab order; an empty required one blocks the
        // submit, and the trigger is flagged and focused instead of a browser bubble on it.
        <input
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          required={required}
          value={value}
          onChange={() => undefined}
          onInvalid={(e) => {
            e.preventDefault()
            setInvalid(true)
            triggerRef.current?.focus()
          }}
        />
      )}
      {open &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={ariaLabelledBy ?? (ariaLabel ? undefined : id)}
            aria-label={ariaLabel}
            className="select-popup"
            style={popupStyle}
            data-placement={placement?.bottom !== undefined ? 'top' : 'bottom'}
          >
            {flat.length === 0 && <div className="select-empty">—</div>}
            {options.map((item, g) =>
              isGroup(item) ? (
                <div key={`group-${g}`} role="group" aria-labelledby={`${id}-group-${g}`} className="select-group">
                  <div id={`${id}-group-${g}`} role="presentation" className="select-group-label">
                    {item.label}
                  </div>
                  {item.options.map((option, k) => renderOption(option, offsets[g] + k))}
                </div>
              ) : (
                renderOption(item, offsets[g])
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

import { useCallback, useEffect, useId, useMemo, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { fold, popupProps, usePopupPlacement } from './popup'

export interface ComboboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list' | 'role'> {
  value: string
  /** Values offered while typing. The field still takes any text. */
  suggestions: readonly string[]
  /** Called with the text on every keystroke and when a suggestion is taken. */
  onValueChange: (value: string) => void
}

/**
 * An editable text field with suggestions: the WAI-ARIA combobox with list autocomplete, drawn
 * like Select (the browser's datalist popup cannot be styled). Typing filters the suggestions by
 * substring, ignoring case and accents; any text is accepted.
 *
 * Keys: ArrowDown/ArrowUp open the list and move through it; Enter takes the active suggestion,
 * or just closes the list when none is active (it submits the form only when the list is closed); Escape closes the list without leaving
 * the dialog it sits in; Tab or a click elsewhere closes it.
 */
export function Combobox({ value, suggestions, onValueChange, id: idProp, className = '', onKeyDown: onKeyDownProp, onBlur, ...inputProps }: ComboboxProps) {
  const autoId = useId()
  const id = idProp ?? `combobox-${autoId}`
  const listId = `${id}-listbox`
  const optionId = useCallback((index: number) => `${id}-option-${index}`, [id])

  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const matches = useMemo(() => {
    const query = fold(value.trim())
    const unique = [...new Set(suggestions.filter(Boolean))]
    if (!query) return unique
    const found = unique.filter((s) => fold(s).includes(query))
    // The only match being exactly what is typed offers nothing new: the list stays closed.
    return found.length === 1 && fold(found[0]) === query ? [] : found
  }, [value, suggestions])

  const shown = open && matches.length > 0
  const placement = usePopupPlacement(shown, inputRef, listRef)
  const activeIndex = active < matches.length ? active : -1

  const close = () => {
    setOpen(false)
    setActive(-1)
  }

  const take = (index: number) => {
    const suggestion = matches[index]
    if (suggestion !== undefined) onValueChange(suggestion)
    close()
  }

  // A press outside both the field and the list closes it.
  useEffect(() => {
    if (!shown) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (inputRef.current?.contains(target) || listRef.current?.contains(target)) return
      close()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [shown])

  useEffect(() => {
    if (!shown || !placement || activeIndex < 0) return
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest' })
  }, [shown, placement, activeIndex, optionId])

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDownProp?.(e)
    if (e.defaultPrevented) return
    const { key } = e
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault()
      if (!matches.length) return
      if (!shown) {
        setOpen(true)
        setActive(e.altKey ? -1 : key === 'ArrowDown' ? 0 : matches.length - 1)
        return
      }
      if (e.altKey) return
      setActive((i) => {
        const from = i < matches.length ? i : -1
        if (key === 'ArrowDown') return from + 1 >= matches.length ? 0 : from + 1
        return from <= 0 ? matches.length - 1 : from - 1
      })
    } else if (key === 'Enter') {
      // While the list is open, Enter belongs to it: it never submits the form.
      if (!shown) return
      e.preventDefault()
      if (activeIndex >= 0) take(activeIndex)
      else close()
    } else if (key === 'Escape') {
      if (shown) {
        // Close the list only: the dialog or drawer around the field stays open.
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    } else if (key === 'Tab') {
      close()
    }
  }

  return (
    <>
      <input
        // First, so the props that make this a combobox cannot be overridden.
        {...inputProps}
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        className={`input ${className}`}
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          onBlur?.(e)
          close()
        }}
      />
      {shown &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={inputProps['aria-labelledby']}
            aria-label={inputProps['aria-label']}
            className="select-popup"
            // Keep the focus in the field on any press in the list: an option, its padding or its scrollbar.
            onMouseDown={(e) => e.preventDefault()}
            {...popupProps(placement)}
          >
            {matches.map((suggestion, i) => (
              <div
                key={suggestion}
                id={optionId(i)}
                role="option"
                aria-selected={i === activeIndex}
                data-active={i === activeIndex || undefined}
                className="select-option combobox-option"
                onMouseMove={() => active !== i && setActive(i)}
                onClick={() => take(i)}
              >
                {suggestion}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}

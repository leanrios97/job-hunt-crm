import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY } from '../lib/theme'
import { ThemeToggle } from './ThemeToggle'

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme')
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('ThemeToggle', () => {
  it('is a toggle button that reports whether dark mode is on', () => {
    render(<ThemeToggle />)
    const button = screen.getByRole('button', { name: 'Dark mode' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches to dark and back, persisting the choice', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)
    const button = screen.getByRole('button', { name: 'Dark mode' })

    await user.click(button)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')

    await user.click(button)
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
  })

  it('starts pressed when dark was picked on an earlier visit', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    document.documentElement.setAttribute('data-theme', 'dark')
    render(<ThemeToggle />)
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('ThemeToggle following the system', () => {
  it('repaints when the system preference changes and nothing was picked', async () => {
    let dark = false
    const listeners = new Set<() => void>()
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        get matches() {
          return query.includes('dark') ? dark : false
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      })),
    )
    render(<ThemeToggle />)
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    dark = true
    act(() => listeners.forEach((fn) => fn()))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true')
    // Following the system is not a choice: nothing is stored.
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('keeps an explicit choice when the system changes', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    document.documentElement.setAttribute('data-theme', 'light')
    let dark = false
    const listeners = new Set<() => void>()
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        get matches() {
          return query.includes('dark') ? dark : false
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      })),
    )
    render(<ThemeToggle />)
    dark = true
    act(() => listeners.forEach((fn) => fn()))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })
})

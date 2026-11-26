import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The script as shipped, loaded as text through Vite.
import source from '../../../public/theme-init.js?raw'
import { THEME_STORAGE_KEY } from './theme'

// The pre-paint script in public/: it must always leave a data-theme on <html>, because the
// dark tokens are defined once, under [data-theme='dark'].
const run = () => new Function(source)()

function prefersDark(dark: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query.includes('dark') ? dark : false, media: query })))
}

beforeEach(() => document.documentElement.removeAttribute('data-theme'))
afterEach(() => vi.unstubAllGlobals())

describe('theme-init.js', () => {
  it('paints the stored theme', () => {
    prefersDark(true)
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    run()
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  it('follows the system preference when nothing is stored', () => {
    prefersDark(true)
    run()
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    prefersDark(false)
    run()
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  it('falls back to light when it cannot tell', () => {
    vi.stubGlobal('matchMedia', undefined)
    run()
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })
})

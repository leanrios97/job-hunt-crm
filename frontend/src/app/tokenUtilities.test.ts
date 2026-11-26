import { describe, expect, it } from 'vitest'

// Every component, as text (tests excluded). Screens draw from the token utilities (bg-surface,
// text-ink, border-line, bg-accent...); slate/sky/white only survive as a bridge for the named
// catalog palettes in .ts files, so they must not creep back into markup.
const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('token utilities', () => {
  it('keeps slate, sky and white utilities out of the markup', () => {
    const offenders = Object.entries(sources).flatMap(([path, source]) =>
      (source.match(/(?<![\w-])[a-z-]+-(?:slate-\d+|sky-\d+|white)(?:\/\d+)?(?![\w-])/g) ?? []).map((cls) => `${path}: ${cls}`),
    )
    expect(offenders).toEqual([])
  })
})

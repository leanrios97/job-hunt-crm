import { describe, expect, it } from 'vitest'

// Every source file, as text (tests excluded): the native <select> popup cannot be styled, so
// the app draws its own (shared/ui/Select.tsx). This keeps a native one from creeping back.
const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('selects', () => {
  it('uses the design-system Select instead of a native <select>', () => {
    const offenders = Object.entries(sources)
      .filter(([, source]) => /<select[\s>]/.test(source))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import source from './DismissalCharts.tsx?raw'

// Colors drawn in JS must read the theme tokens, or they stay light in dark mode
// (e.g. a #f1f5f9 grid on a dark surface).
describe('DismissalCharts.tsx colors', () => {
  it('uses CSS variables, not hard-coded hex colors', () => {
    expect(source.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { niceMax } from './chart'

describe('chart scale', () => {
  it('rounds the chart scale up to a round number', () => {
    expect(niceMax(0)).toBe(1)
    expect(niceMax(0.3)).toBeCloseTo(0.5)
    expect(niceMax(2)).toBe(2)
    expect(niceMax(2.1)).toBe(2.5)
    expect(niceMax(7)).toBe(10)
  })
})

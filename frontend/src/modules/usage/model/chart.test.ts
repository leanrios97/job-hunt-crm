import { describe, expect, it } from 'vitest'
import { linePath, linePoints, niceMax, xTickIndices } from './chart'

describe('chart scale', () => {
  it('rounds the chart scale up to a round number', () => {
    expect(niceMax(0)).toBe(1)
    expect(niceMax(0.3)).toBeCloseTo(0.5)
    expect(niceMax(2)).toBe(2)
    expect(niceMax(2.1)).toBe(2.5)
    expect(niceMax(7)).toBe(10)
  })
})

describe('line points', () => {
  it('puts each day at the centre of its slot and scales the value from the baseline', () => {
    const near = (n: number) => expect.closeTo(n, 6)
    expect(linePoints([0, 1, 2], 2)).toEqual([
      { x: near(100 / 6), y: near(100) },
      { x: near(50), y: near(50) },
      { x: near(500 / 6), y: near(0) },
    ])
  })

  it('centres a single day', () => {
    expect(linePoints([1], 2)).toEqual([{ x: 50, y: 50 }])
  })

  it('draws one vertex per point', () => {
    expect(linePath([{ x: 25, y: 100 }, { x: 75, y: 33.3333 }])).toBe('M25 100L75 33.33')
    expect(linePath([])).toBe('')
  })
})

describe('x-axis ticks', () => {
  it('labels every day of a short range', () => {
    expect(xTickIndices(1)).toEqual([0])
    expect(xTickIndices(3)).toEqual([0, 1, 2])
  })

  it('thins a long range to a few evenly spaced days, always ending on the last one', () => {
    expect(xTickIndices(7)).toEqual([0, 2, 4, 6])
    expect(xTickIndices(30)).toEqual([0, 6, 12, 18, 24, 29])
    expect(xTickIndices(90).length).toBeLessThanOrEqual(6)
    expect(xTickIndices(90).at(-1)).toBe(89)
  })

  it('drops the tick before the last one when they would crowd each other', () => {
    // step 3 -> 0, 3, 6, 9, 12 and the last (13) is 1 day after 12, so 12 goes.
    expect(xTickIndices(14)).toEqual([0, 3, 6, 9, 13])
  })

  it('has no ticks without days', () => {
    expect(xTickIndices(0)).toEqual([])
  })
})

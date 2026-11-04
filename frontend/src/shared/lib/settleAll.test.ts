import { describe, expect, it } from 'vitest'
import { settleAll } from './settleAll'

describe('settleAll', () => {
  it('never runs more than the limit at once, and runs every item', async () => {
    let running = 0
    let peak = 0
    const results = await settleAll([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 1))
      running--
      return n * 10
    })
    expect(peak).toBe(3)
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : null))).toEqual([10, 20, 30, 40, 50, 60, 70])
  })

  it('keeps going after a failure and reports it in place', async () => {
    const results = await settleAll(['a', 'b', 'c'], 2, async (s) => {
      if (s === 'b') throw new Error('nope')
      return s
    })
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
    expect((results[1] as PromiseRejectedResult).reason).toEqual(new Error('nope'))
  })

  it('handles an empty list', async () => {
    expect(await settleAll([], 3, async () => 1)).toEqual([])
  })
})

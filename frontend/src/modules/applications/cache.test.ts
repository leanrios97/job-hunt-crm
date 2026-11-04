import { describe, expect, it } from 'vitest'
import { makeApplication, paginated } from '../../test/fixtures'
import { cachedStatus, withStatus } from './cache'

describe('withStatus', () => {
  it('moves only the matching application, keeping the page otherwise intact', () => {
    const page = paginated([makeApplication({ id: 1, status: 'applied' }), makeApplication({ id: 2, status: 'applied' })])
    const moved = withStatus(page, 2, 'offer')
    expect(moved?.results.map((a) => a.status)).toEqual(['applied', 'offer'])
    expect(moved?.count).toBe(page.count)
    expect(page.results[1].status).toBe('applied')
  })

  it('leaves an empty cache entry alone', () => {
    expect(withStatus(undefined, 1, 'offer')).toBeUndefined()
  })
})

describe('cachedStatus', () => {
  it('finds the status in whichever cached page holds the application', () => {
    const pages = [
      [['a'], undefined],
      [['b'], paginated([makeApplication({ id: 1, status: 'applied' })])],
      [['c'], paginated([makeApplication({ id: 2, status: 'offer' })])],
    ] as const
    expect(cachedStatus(pages, 2)).toBe('offer')
    expect(cachedStatus(pages, 9)).toBeUndefined()
  })
})

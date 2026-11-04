import { describe, expect, it } from 'vitest'
import { makeApplication, paginated } from '../../../test/fixtures'
import { shownStatus, withStatus } from './status'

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

describe('shownStatus', () => {
  it('shows the status being saved while the move is pending, then the stored one', () => {
    expect(shownStatus('applied', { status: 'offer' })).toBe('offer')
    expect(shownStatus('applied', undefined)).toBe('applied')
  })
})

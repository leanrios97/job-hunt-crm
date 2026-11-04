import { describe, expect, it } from 'vitest'
import { shownStatus } from './status'

describe('shownStatus', () => {
  it('shows the status being saved while the move is pending, then the stored one', () => {
    expect(shownStatus('applied', { status: 'offer' })).toBe('offer')
    expect(shownStatus('applied', undefined)).toBe('applied')
  })
})

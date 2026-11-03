import { afterEach, describe, expect, it, vi } from 'vitest'
import { readStorage, writeStorage } from './storage'

describe('storage helpers', () => {
  afterEach(() => vi.restoreAllMocks())

  it('round-trips JSON values', () => {
    writeStorage('k', { a: [1, 2] })
    expect(readStorage('k', null)).toEqual({ a: [1, 2] })
  })

  it('returns the fallback when the key is missing or malformed', () => {
    expect(readStorage('missing', 'x')).toBe('x')
    localStorage.setItem('bad', '{not json')
    expect(readStorage('bad', 'y')).toBe('y')
  })

  it('swallows storage errors', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readStorage('k', 'fallback')).toBe('fallback')
    expect(() => writeStorage('k', 1)).not.toThrow()
  })
})

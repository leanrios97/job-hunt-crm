import { describe, expect, it } from 'vitest'
import type { CatalogItem, StatusItem } from './types'
import {
  closedBlocker,
  countsAsActiveBlocker,
  deactivateBlocker,
  defaultBlocker,
  deleteBlocker,
  displayName,
  moveItem,
} from './rules'

const item = (extra: Partial<CatalogItem> = {}): CatalogItem => ({
  id: 1,
  key: 'linkedin',
  label: '',
  order: 1,
  is_active: true,
  is_default: false,
  usage_count: 0,
  ...extra,
})

const status = (extra: Partial<StatusItem> = {}): StatusItem => ({
  ...item({ key: 'applied' }),
  color: 'slate',
  counts_as_active: false,
  is_closed: false,
  ...extra,
})

describe('displayName (label fallback precedence)', () => {
  const builtin = (key: string) => ({ linkedin: 'LinkedIn' })[key]

  it('prefers the label typed in Settings', () => {
    expect(displayName(item({ label: 'My network' }), builtin)).toBe('My network')
  })

  it('falls back to the built-in translation when the label is blank', () => {
    expect(displayName(item({ label: '' }), builtin)).toBe('LinkedIn')
    expect(displayName(item({ label: '   ' }), builtin)).toBe('LinkedIn')
  })

  it('falls back to the raw key when there is no translation either', () => {
    expect(displayName(item({ key: 'custom_1' }), builtin)).toBe('custom_1')
  })
})

describe('status flags: closed and "triggers follow-ups" are mutually exclusive', () => {
  it('blocks counting a closed status as active', () => {
    expect(countsAsActiveBlocker(status({ is_closed: true }))).toBe('closed')
    expect(countsAsActiveBlocker(status())).toBeNull()
  })

  it('blocks closing a status that counts as active', () => {
    expect(closedBlocker(status({ counts_as_active: true }))).toBe('countsAsActive')
    expect(closedBlocker(status())).toBeNull()
  })
})

describe('default item', () => {
  it('must stay available', () => {
    expect(deactivateBlocker(item({ is_default: true }))).toBe('default')
    expect(deactivateBlocker(item())).toBeNull()
  })

  it('can only be chosen among available items', () => {
    expect(defaultBlocker(item({ is_active: false }))).toBe('inactive')
    expect(defaultBlocker(item())).toBeNull()
  })
})

describe('deleteBlocker', () => {
  it('blocks deleting the default', () => {
    expect(deleteBlocker(item({ is_default: true }))).toBe('default')
  })

  it('blocks deleting an item in use', () => {
    expect(deleteBlocker(item({ usage_count: 2 }))).toBe('inUse')
  })

  it('reports the default first when both apply', () => {
    expect(deleteBlocker(item({ is_default: true, usage_count: 2 }))).toBe('default')
  })

  it('allows deleting an unused, non-default item', () => {
    expect(deleteBlocker(item())).toBeNull()
  })
})

describe('moveItem', () => {
  it('swaps an item with its neighbour and returns the full new order', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([1, 3, 2])
  })

  it('leaves the order alone past either end', () => {
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3])
  })

  it('does not mutate the input', () => {
    const ids = [1, 2, 3]
    moveItem(ids, 0, 1)
    expect(ids).toEqual([1, 2, 3])
  })
})

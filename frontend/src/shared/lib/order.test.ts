import { describe, expect, it } from 'vitest'
import { moveItem, nextOrder, sortByOrder } from './order'

describe('moveItem', () => {
  it('moves an item to a new index without mutating the input', () => {
    const input = ['a', 'b', 'c', 'd']
    expect(moveItem(input, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(input, 3, 1)).toEqual(['a', 'd', 'b', 'c'])
    expect(input).toEqual(['a', 'b', 'c', 'd'])
  })

  it('ignores out-of-range moves', () => {
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 1, 2)).toEqual(['a', 'b'])
  })
})

describe('sortByOrder', () => {
  it('sorts by order, then id on ties (the backend ordering)', () => {
    const items = [
      { id: 3, order: 1 },
      { id: 2, order: 0 },
      { id: 1, order: 1 },
    ]
    expect(sortByOrder(items).map((i) => i.id)).toEqual([2, 1, 3])
  })
})

describe('nextOrder', () => {
  it('is one past the highest order, or 0 for an empty list', () => {
    expect(nextOrder([{ order: 4 }, { order: 1 }])).toBe(5)
    expect(nextOrder([])).toBe(0)
  })
})

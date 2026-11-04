import { describe, expect, it } from 'vitest'
import { createQueryKeys } from './queryKeys'

describe('createQueryKeys', () => {
  const keys = createQueryKeys('things')

  it('nests every key under the root', () => {
    expect(keys.all).toEqual(['things'])
    expect(keys.lists()).toEqual(['things', 'list'])
    expect(keys.list({ page: 2 })).toEqual(['things', 'list', { page: 2 }])
    expect(keys.detail(3)).toEqual(['things', 'detail', 3])
  })

  it('builds nested reads whose prefix covers every id', () => {
    expect(keys.scope('activity', 7)).toEqual(['things', 'activity', 7])
    expect(keys.scope('activity')).toEqual(['things', 'activity'])
  })
})

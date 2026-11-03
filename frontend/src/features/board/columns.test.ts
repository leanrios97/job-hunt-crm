import { describe, expect, it } from 'vitest'
import type { JobApplication } from '../../api/types'
import { makeChoices, makeStatusChoice } from '../../test/fixtures'
import { boardColumns, canDropOn, groupByStatus } from './columns'

const app = (id: number, status: string) => ({ id, status }) as JobApplication
const statuses = makeChoices().status

describe('boardColumns', () => {
  it('shows every active status in catalog order', () => {
    expect(boardColumns(statuses, []).map((s) => s.value)).toEqual([
      'draft',
      'applied',
      'in_review',
      'interviewing',
      'technical_test',
      'offer',
      'hired',
      'rejected',
      'ghosted',
      'withdrawn',
    ])
  })

  it('includes user-created statuses where the catalog puts them', () => {
    const custom = [...statuses.slice(0, 2), makeStatusChoice('on_hold', 'orange', { label: 'On hold' }), ...statuses.slice(2)]
    expect(boardColumns(custom, []).map((s) => s.value).slice(0, 3)).toEqual(['draft', 'applied', 'on_hold'])
  })

  it('hides an inactive status unless an application still uses it', () => {
    const withInactive = statuses.map((s) => (s.value === 'ghosted' ? { ...s, is_active: false } : s))
    expect(boardColumns(withInactive, []).map((s) => s.value)).not.toContain('ghosted')
    expect(boardColumns(withInactive, [app(1, 'ghosted')]).map((s) => s.value)).toContain('ghosted')
  })
})

describe('groupByStatus', () => {
  it('groups applications into every column, keeping input order and empty columns', () => {
    const keys = statuses.map((s) => s.value)
    const grouped = groupByStatus([app(1, 'offer'), app(2, 'applied'), app(3, 'offer'), app(4, 'ghosted')], keys)
    expect(Object.keys(grouped)).toEqual(keys)
    expect(grouped.offer.map((a) => a.id)).toEqual([1, 3])
    expect(grouped.applied.map((a) => a.id)).toEqual([2])
    expect(grouped.ghosted.map((a) => a.id)).toEqual([4])
    expect(grouped.draft).toEqual([])
  })

  it('ignores statuses without a column instead of crashing', () => {
    const grouped = groupByStatus([app(1, 'mystery')], ['applied'])
    expect(Object.values(grouped).flat()).toEqual([])
  })
})

describe('canDropOn', () => {
  const withInactive = statuses.map((s) => (s.value === 'ghosted' ? { ...s, is_active: false } : s))
  const targets = withInactive.filter((s) => s.is_active)

  it('accepts drops on active status columns', () => {
    expect(canDropOn('offer', targets)).toBe(true)
  })

  it('rejects an inactive column that is only shown because it still holds cards', () => {
    expect(canDropOn('ghosted', targets)).toBe(false)
  })

  it('rejects ids that are not columns, such as a card id', () => {
    expect(canDropOn(42, targets)).toBe(false)
    expect(canDropOn('mystery', targets)).toBe(false)
  })
})

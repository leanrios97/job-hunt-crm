import { describe, expect, it } from 'vitest'
import { emptyMetricForm, latestSnapshot, metricPayload, snapshotForDate } from './metrics'
import type { MetricSnapshot } from './types'

const snap = (id: number, date: string, views = 0): MetricSnapshot => ({
  id,
  variant: 1,
  date,
  views,
  likes: 0,
  comments: 0,
  saves: 0,
  shares: 0,
  clicks: 0,
  created_at: '',
  updated_at: '',
})

describe('latestSnapshot', () => {
  it('picks the newest date, ties broken by id', () => {
    expect(latestSnapshot([snap(1, '2026-11-01'), snap(2, '2026-11-03'), snap(3, '2026-11-03')])?.id).toBe(3)
    expect(latestSnapshot([])).toBeNull()
  })
})

describe('snapshotForDate', () => {
  it('finds the snapshot of that day so a second save updates it instead of colliding', () => {
    const list = [snap(1, '2026-11-01'), snap(2, '2026-11-03')]
    expect(snapshotForDate(list, '2026-11-03')?.id).toBe(2)
    expect(snapshotForDate(list, '2026-11-09')).toBeUndefined()
  })
})

describe('metricPayload', () => {
  it('turns the form strings into non-negative integers, blank meaning 0', () => {
    expect(metricPayload(7, { ...emptyMetricForm('2026-11-06'), views: '120', likes: ' 5 ' })).toEqual({
      variant: 7,
      date: '2026-11-06',
      views: 120,
      likes: 5,
      comments: 0,
      saves: 0,
      shares: 0,
      clicks: 0,
    })
  })

  it('rejects negatives and decimals, naming the field', () => {
    expect(metricPayload(7, { ...emptyMetricForm('2026-11-06'), views: '-1' })).toEqual({ errors: { views: 'invalid' } })
    expect(metricPayload(7, { ...emptyMetricForm('2026-11-06'), saves: '1.5' })).toEqual({ errors: { saves: 'invalid' } })
  })

  it('requires a date', () => {
    expect(metricPayload(7, emptyMetricForm(''))).toEqual({ errors: { date: 'required' } })
  })
})

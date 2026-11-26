import { describe, expect, it } from 'vitest'
import { FUNNEL_STAGES, OFF_FLOW_STAGES, stageCounts, stageOf } from './stage'

describe('stageOf', () => {
  it('maps every built-in status onto its pipeline stage', () => {
    expect(stageOf('draft')).toBe('draft')
    expect(stageOf('applied')).toBe('applied')
    expect(stageOf('in_review')).toBe('review')
    expect(stageOf('interviewing')).toBe('interview')
    expect(stageOf('technical_test')).toBe('test')
    expect(stageOf('offer')).toBe('offer')
    // Hired ends the process, but on the positive side of the funnel.
    expect(stageOf('hired')).toBe('offer')
    expect(stageOf('ghosted')).toBe('noreply')
    expect(stageOf('rejected')).toBe('closed')
    expect(stageOf('withdrawn')).toBe('closed')
  })

  it('places a custom status by whether it closes the process', () => {
    expect(stageOf('on_hold', { is_closed: true })).toBe('closed')
    expect(stageOf('on_hold', { is_closed: false })).toBe('applied')
    expect(stageOf('on_hold')).toBe('applied')
  })
})

describe('stageCounts', () => {
  it('adds up the statuses of each stage and lists which statuses it covers', () => {
    const counts = stageCounts({ applied: 2, in_review: 1, rejected: 3, withdrawn: 1, ghosted: 2, hired: 1, offer: 0 })
    expect(counts.applied).toEqual({ count: 2, statuses: ['applied'] })
    expect(counts.closed).toEqual({ count: 4, statuses: ['rejected', 'withdrawn'] })
    expect(counts.offer).toEqual({ count: 1, statuses: ['hired', 'offer'] })
    expect(counts.noreply.count).toBe(2)
  })

  it('reports zero for a stage with no statuses', () => {
    const counts = stageCounts({ applied: 1 })
    expect(counts.test).toEqual({ count: 0, statuses: [] })
  })

  it('uses the catalog to place custom statuses', () => {
    const counts = stageCounts({ paused: 2 }, [{ value: 'paused', is_closed: true }])
    expect(counts.closed).toEqual({ count: 2, statuses: ['paused'] })
  })

  it('splits the funnel from the off-flow stages', () => {
    expect(FUNNEL_STAGES).toEqual(['draft', 'applied', 'review', 'interview', 'test', 'offer'])
    expect(OFF_FLOW_STAGES).toEqual(['noreply', 'closed'])
  })
})

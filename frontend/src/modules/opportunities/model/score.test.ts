import { describe, expect, it } from 'vitest'
import { DEFAULT_SCORE_THRESHOLDS, scoreLevel } from './score'

describe('scoreLevel', () => {
  it('uses the thresholds the summary sends', () => {
    const thresholds = { high: 80, medium: 50 }
    expect(scoreLevel(80, thresholds)).toBe('high')
    expect(scoreLevel(79, thresholds)).toBe('medium')
    expect(scoreLevel(50, thresholds)).toBe('medium')
    expect(scoreLevel(49, thresholds)).toBe('low')
  })

  it('falls back to the backend defaults before the summary loads', () => {
    expect(DEFAULT_SCORE_THRESHOLDS).toEqual({ high: 70, medium: 40 })
    expect(scoreLevel(70)).toBe('high')
    expect(scoreLevel(40)).toBe('medium')
    expect(scoreLevel(39)).toBe('low')
  })
})

describe('clampScore', () => {
  it('keeps a score inside 0..100 for the meter width', async () => {
    const { clampScore } = await import('./score')
    expect(clampScore(82)).toBe(82)
    expect(clampScore(-5)).toBe(0)
    expect(clampScore(140)).toBe(100)
    expect(clampScore(Number.NaN)).toBe(0)
  })
})

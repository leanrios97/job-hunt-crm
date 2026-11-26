/** Where a 0-100 rule score stands: good matches stand out. */
export type ScoreLevel = 'high' | 'medium' | 'low'

export interface ScoreThresholds {
  high: number
  medium: number
}

/**
 * Fallback until /api/opportunities/summary/ loads its `score_thresholds`. Keep in sync with
 * backend opportunities/service.py HIGH_SCORE (the bell's threshold) and MEDIUM_SCORE.
 */
export const DEFAULT_SCORE_THRESHOLDS: ScoreThresholds = { high: 70, medium: 40 }

export function scoreLevel(score: number, thresholds: ScoreThresholds = DEFAULT_SCORE_THRESHOLDS): ScoreLevel {
  if (score >= thresholds.high) return 'high'
  if (score >= thresholds.medium) return 'medium'
  return 'low'
}

/** A score bounded to 0..100 (e.g. for a meter width); anything not a number reads as 0. */
export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0
  return Math.min(100, Math.max(0, score))
}

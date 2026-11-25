import type { Id } from '../../../shared/api'

export type { Id }

export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'other'] as const
export type Platform = (typeof PLATFORMS)[number]

export const VARIANT_STATUSES = ['draft', 'scheduled', 'published'] as const
export type VariantStatus = (typeof VARIANT_STATUSES)[number]

export const PIECE_FORMATS = ['reel', 'photo'] as const
export type PieceFormat = (typeof PIECE_FORMATS)[number]

export const IDEA_STATUSES = ['proposed', 'accepted', 'discarded', 'converted'] as const
export type IdeaStatus = (typeof IDEA_STATUSES)[number]

export const METRIC_FIELDS = ['views', 'likes', 'comments', 'saves', 'shares', 'clicks'] as const
export type MetricField = (typeof METRIC_FIELDS)[number]

interface Timestamps {
  created_at: string
  updated_at: string
}

export interface ContentProject extends Timestamps {
  id: Id
  name: string
  description: string
}

export interface Account extends Timestamps {
  id: Id
  project: Id
  platform: Platform
  handle: string
  url: string
}

export interface Topic extends Timestamps {
  id: Id
  project: Id
  name: string
  description: string
}

export interface Piece extends Timestamps {
  id: Id
  project: Id
  topic: Id | null
  format: PieceFormat
  title: string
  description: string
  language: string
  production_date: string | null
  production_done: boolean
}

export interface Idea extends Timestamps {
  id: Id
  project: Id
  topic: Id | null
  title: string
  description: string
  status: IdeaStatus
  source: 'manual' | 'ai'
  converted_piece: Id | null
}

export interface PlatformVariant extends Timestamps {
  id: Id
  piece: Id
  account: Id
  caption: string
  url: string
  status: VariantStatus
  scheduled_at: string | null
  published_at: string | null
}

export type MetricCounters = Record<MetricField, number>

export interface MetricSnapshot extends Timestamps, MetricCounters {
  id: Id
  variant: Id
  date: string
}

/** A published variant with its newest snapshot (`projects/{id}/published/`). */
export interface PublishedVariant {
  id: Id
  piece: Id
  piece_title: string
  format: PieceFormat
  account: Id
  platform: Platform
  handle: string
  caption: string
  url: string
  published_at: string
  latest_metrics: MetricSnapshot | null
}

export interface RoadmapPieceItem {
  kind: 'piece'
  id: Id
  title: string
  project: Id
  project_name: string
  topic: Id | null
  format: PieceFormat
  /** Null for a piece not planned yet. */
  production_date: string | null
  /** Production date before today. */
  overdue: boolean
}

export interface RoadmapVariantItem {
  kind: 'variant'
  id: Id
  piece: Id
  piece_title: string
  project: Id
  project_name: string
  platform: Platform
  handle: string
  status: VariantStatus
  scheduled_at: string | null
  published_at: string | null
  /** Scheduled and its time has already passed. */
  overdue: boolean
}

/** The weekly content board, one list per real state. Overdue items show in every week. */
export interface Roadmap {
  week_start: string
  week_end: string
  /** Pieces not produced yet: planned for the week, overdue or undated. */
  to_produce: RoadmapPieceItem[]
  /** Every draft publication (drafts have no date). */
  drafts: RoadmapVariantItem[]
  /** Scheduled within the week, plus overdue ones. */
  scheduled: RoadmapVariantItem[]
  /** Variants published within the week, oldest first. */
  published: RoadmapVariantItem[]
}

/** One row of `projects/{id}/topics/summary/`; `topic` and `name` are null for pieces without a topic. */
export interface TopicSummaryRow {
  topic: Id | null
  name: string | null
  pieces_count: number
  published_variants_count: number
  last_published_at: string | null
  metrics: MetricCounters
  average_views_per_published_variant: number | null
  by_format: Record<PieceFormat, FormatSummary>
}

/** Published count and average views of one format inside a topic summary row. */
export interface FormatSummary {
  published_variants: number
  average_views_per_published_variant: number | null
}

/** Answer of `POST publications/`: what the single transaction created (or reused). */
export interface PublicationResult {
  piece: Piece
  variant: PlatformVariant
  metrics: MetricSnapshot | null
}

/** `GET ai-budget/`: today's idea-suggestion spend against the daily cap (USD). */
export interface AiBudget {
  model: string
  daily_cap_usd: number
  spent_today_usd: number
  remaining_usd: number
}

/** `POST projects/{id}/suggest-ideas/`. */
export interface SuggestIdeasResult {
  ideas: Idea[]
  cost_usd: number
  budget: AiBudget
}

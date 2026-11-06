/** Token counts and cost of a group of Claude calls (`/api/usage/summary/`). */
export interface UsageBucket {
  cost_usd: number
  calls: number
  input_tokens: number
  output_tokens: number
  cache_creation_5m_input_tokens: number
  cache_creation_1h_input_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
  /** Share (0..1) of the prompt tokens read from the cache. */
  cache_hit_share: number
}

export interface UsageSummary {
  from: string
  to: string
  currency: 'USD'
  totals: UsageBucket
  by_model: (UsageBucket & { model: string })[]
  by_day: (UsageBucket & { date: string })[]
  top_conversations: (UsageBucket & {
    thread_id: string
    /** "assistant" for chat threads; other features key their calls "<origin>:<subject id>". */
    origin: string
    subject_id: string | null
    conversation_id: number | null
    title: string | null
  })[]
  /** Models with calls but no price version in effect (counted at 0 USD). */
  unpriced_models: string[]
}

export type PriceSource = 'seed' | 'manual' | 'web'

/** One version of a model's prices, USD per million tokens. */
export interface ModelPrice {
  id: number
  model: string
  input_per_mtok: number
  output_per_mtok: number
  cache_write_5m_per_mtok: number
  cache_write_1h_per_mtok: number
  cache_read_per_mtok: number
  currency: 'USD'
  effective_from: string
  source: PriceSource
  source_url: string
  created_at: string
}

export interface PriceTable {
  current: ModelPrice[]
  history: ModelPrice[]
}

export type PriceRates = Pick<
  ModelPrice,
  'input_per_mtok' | 'output_per_mtok' | 'cache_write_5m_per_mtok' | 'cache_write_1h_per_mtok' | 'cache_read_per_mtok'
>

export interface NewPrice extends PriceRates {
  model: string
  /** ISO datetime; omitted means "from now". */
  effective_from?: string
}

interface RefreshRates {
  input: number
  output: number
  cache_write_5m: number
  cache_write_1h: number
  cache_read: number
}

export interface RefreshResult {
  updated: { model: string; effective_from: string; prices: RefreshRates; previous: RefreshRates | null }[]
  unchanged: string[]
  errors: string[]
  source_url: string
}

import type { RulesLimits } from './types'

/**
 * The static fallback of the backend limits of `post_queries`, used unless the server sends them as
 * `effective.rules_limits`. Keep in sync with backend/opportunities/serializers.py.
 */
export const MAX_POST_QUERIES = 10
export const MAX_POST_QUERY_LENGTH = 500

export interface PostQueryLimits {
  maxQueries: number
  maxChars: number
}

/** The limits in force: the server's when it sent them, else the static ones. */
export function postQueryLimits(server?: RulesLimits): PostQueryLimits {
  return { maxQueries: server?.post_queries_max ?? MAX_POST_QUERIES, maxChars: server?.post_query_max_chars ?? MAX_POST_QUERY_LENGTH }
}
/** LinkedIn search ignores or rejects a phrase with more boolean operators than this. */
export const MAX_BOOLEAN_OPERATORS = 5

// Case-insensitive, like the backend's count: lowercase "and" is an operator for it too.
const OPERATOR = /\b(?:AND|OR|NOT)\b/gi

export interface PostQueriesAnalysis {
  /** The phrases to save: one per non-blank line, trimmed, without repeats. */
  queries: string[]
  tooMany: boolean
  /** 1-based lines (of the typed text) over the length limit. */
  tooLong: number[]
  /** 1-based lines with more boolean operators than LinkedIn handles (a soft warning). */
  manyOperators: number[]
}

/** Reads the one-phrase-per-line text of the editor. */
export function analyzePostQueries(text: string, limits: PostQueryLimits = postQueryLimits()): PostQueriesAnalysis {
  const queries: string[] = []
  const tooLong: number[] = []
  const manyOperators: number[] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    const query = raw.trim()
    if (!query) return
    const line = index + 1
    if (query.length > limits.maxChars) tooLong.push(line)
    if ((query.match(OPERATOR)?.length ?? 0) > MAX_BOOLEAN_OPERATORS) manyOperators.push(line)
    if (!queries.includes(query)) queries.push(query)
  })
  return { queries, tooMany: queries.length > limits.maxQueries, tooLong, manyOperators }
}

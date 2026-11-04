import type { Id } from './types'

/**
 * Hierarchical query keys for one resource, so invalidations can target the whole
 * resource (`all`), every list, one detail or a nested read without hand-built arrays.
 */
export function createQueryKeys<P = Record<string, unknown>>(root: string) {
  return {
    all: [root] as const,
    lists: () => [root, 'list'] as const,
    list: (params: P) => [root, 'list', params] as const,
    detail: (id: Id | undefined) => [root, 'detail', id] as const,
    /** Any other read under the root, e.g. `scope('activity', id)`; `scope('activity')` covers them all. */
    scope: <const T extends readonly unknown[]>(...parts: T) => [root, ...parts] as const,
  }
}

export type QueryKeys = ReturnType<typeof createQueryKeys>

import type { Id } from './types'

/**
 * Hierarchical query keys for one resource, so invalidations can target the whole
 * resource (`all`), every list, or one detail without hand-built arrays.
 */
export function createQueryKeys<P = Record<string, unknown>>(root: string) {
  return {
    all: [root] as const,
    lists: () => [root, 'list'] as const,
    list: (params: P) => [root, 'list', params] as const,
    detail: (id: Id | undefined) => [root, 'detail', id] as const,
  }
}

export type QueryKeys = ReturnType<typeof createQueryKeys>

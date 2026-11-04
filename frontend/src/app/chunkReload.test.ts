import { describe, expect, it } from 'vitest'
import { CHUNK_RELOAD_KEY, isChunkLoadError, tryChunkReload } from './chunkReload'

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/Page-abc.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    "Unable to preload CSS for /assets/index-1.css",
  ])('recognises %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true)
  })

  it('recognises a ChunkLoadError by name', () => {
    const error = new Error('Loading chunk 3 failed')
    error.name = 'ChunkLoadError'
    expect(isChunkLoadError(error)).toBe(true)
  })

  it('ignores other errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError('nope')).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})

describe('tryChunkReload', () => {
  it('reloads once and remembers it', () => {
    const storage = memoryStorage()
    let reloads = 0
    expect(tryChunkReload({ storage, now: 1000, reload: () => reloads++ })).toBe(true)
    expect(reloads).toBe(1)
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBe('1000')
  })

  it('does not reload again right after a reload, so a broken deploy cannot loop', () => {
    const storage = memoryStorage()
    let reloads = 0
    tryChunkReload({ storage, now: 1000, reload: () => reloads++ })
    expect(tryChunkReload({ storage, now: 5000, reload: () => reloads++ })).toBe(false)
    expect(reloads).toBe(1)
  })

  it('allows a new automatic reload for a later deploy', () => {
    const storage = memoryStorage()
    let reloads = 0
    tryChunkReload({ storage, now: 1000, reload: () => reloads++ })
    expect(tryChunkReload({ storage, now: 1000 + 60_000, reload: () => reloads++ })).toBe(true)
    expect(reloads).toBe(2)
  })

  it('does not reload when storage is unavailable (it could not guard against a loop)', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    let reloads = 0
    expect(tryChunkReload({ storage, now: 1000, reload: () => reloads++ })).toBe(false)
    expect(reloads).toBe(0)
  })

  it('does not reload while offline: the new chunk could not load either', () => {
    const storage = memoryStorage()
    let reloads = 0
    expect(tryChunkReload({ storage, now: 1000, reload: () => reloads++, online: false })).toBe(false)
    expect(reloads).toBe(0)
    // The loop guard stays unused, so the first reload after reconnecting still happens.
    expect(storage.getItem(CHUNK_RELOAD_KEY)).toBeNull()
  })
})

/** sessionStorage key holding the time of the last automatic reload. */
export const CHUNK_RELOAD_KEY = 'job-hunt-crm.chunk-reload'

/** A reload within this window of the previous one is not retried (it did not help). */
const RETRY_WINDOW_MS = 30_000

const CHUNK_MESSAGES = [
  'failed to fetch dynamically imported module', // Chromium
  'error loading dynamically imported module', // Firefox
  'importing a module script failed', // Safari
  'unable to preload css', // Vite's preload helper
]

/**
 * True when a lazy page chunk could not be loaded, typically because a deploy replaced the
 * hashed files the open tab still points at.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (error.name === 'ChunkLoadError') return true
  const message = error.message.toLowerCase()
  return CHUNK_MESSAGES.some((text) => message.includes(text))
}

interface ReloadDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  now: number
  reload: () => void
  /** `navigator.onLine`: offline, the reload would fail too, so the error page stays. */
  online?: boolean
}

/**
 * Reloads the page to fetch the new build, at most once per window: if the reload did not
 * fix it, the caller shows the error instead of looping. Returns whether it reloaded.
 */
export function tryChunkReload({ storage, now, reload, online = true }: ReloadDeps): boolean {
  if (!online) return false
  try {
    const last = Number(storage.getItem(CHUNK_RELOAD_KEY))
    if (last && now - last < RETRY_WINDOW_MS) return false
    storage.setItem(CHUNK_RELOAD_KEY, String(now))
  } catch {
    // Without storage there is no loop guard: let the user reload by hand.
    return false
  }
  reload()
  return true
}

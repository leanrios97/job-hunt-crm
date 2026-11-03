/**
 * JSON localStorage helpers for per-browser UI preferences. Storage can be blocked
 * (private mode, disabled site data), so every access is guarded and falls back.
 */
export function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Persisting is a convenience; the UI keeps working without it.
  }
}

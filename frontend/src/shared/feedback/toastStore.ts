export type ToastKind = 'success' | 'error' | 'info'

export interface Toast {
  id: number
  kind: ToastKind
  message: string
  /** How many times this same toast was raised while visible (shown as ×N above 1). */
  count: number
}

export interface ToastStoreOptions {
  /** Auto-dismiss delay per kind, in ms. Errors stay longer so they can be read. */
  durations?: Record<ToastKind, number>
  /** Most toasts on screen at once; the oldest goes first. */
  max?: number
}

export interface ShowOptions {
  /** Overrides the kind's duration; 0 keeps the toast until dismissed. */
  duration?: number
}

const DEFAULT_DURATIONS: Record<ToastKind, number> = { success: 4000, info: 4000, error: 7000 }

/**
 * A tiny external store (useSyncExternalStore-compatible) for transient notifications.
 * It owns the auto-dismiss timers so any code, React or not, can raise a toast.
 */
export function createToastStore({ durations = DEFAULT_DURATIONS, max = 5 }: ToastStoreOptions = {}) {
  let toasts: readonly Toast[] = []
  let nextId = 1
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const listeners = new Set<() => void>()

  function emit(next: readonly Toast[]) {
    toasts = next
    listeners.forEach((listener) => listener())
  }

  function clearTimer(id: number) {
    const timer = timers.get(id)
    if (timer !== undefined) clearTimeout(timer)
    timers.delete(id)
  }

  function dismiss(id: number) {
    clearTimer(id)
    if (toasts.some((t) => t.id === id)) emit(toasts.filter((t) => t.id !== id))
  }

  function startTimer(id: number, duration: number) {
    clearTimer(id)
    if (duration > 0) timers.set(id, setTimeout(() => dismiss(id), duration))
  }

  /** Raises a toast. The same kind and message already on screen is refreshed (timer and count), not stacked. */
  function show(kind: ToastKind, message: string, options: ShowOptions = {}): number {
    const duration = options.duration ?? durations[kind]
    const existing = toasts.find((t) => t.kind === kind && t.message === message)
    if (existing) {
      emit(toasts.map((t) => (t.id === existing.id ? { ...t, count: t.count + 1 } : t)))
      startTimer(existing.id, duration)
      return existing.id
    }
    const id = nextId++
    const next = [...toasts, { id, kind, message, count: 1 }]
    const dropped = next.slice(0, Math.max(0, next.length - max))
    dropped.forEach((t) => clearTimer(t.id))
    emit(next.slice(dropped.length))
    startTimer(id, duration)
    return id
  }

  return {
    show,
    dismiss,
    clear() {
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
      emit([])
    },
    getSnapshot: () => toasts,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type ToastStore = ReturnType<typeof createToastStore>

/** The app-wide store rendered by <Toaster />. */
export const toastStore = createToastStore()

/** Imperative API for non-React code (e.g. the QueryClient's mutation cache). */
export const toast = {
  success: (message: string, options?: ShowOptions) => toastStore.show('success', message, options),
  error: (message: string, options?: ShowOptions) => toastStore.show('error', message, options),
  info: (message: string, options?: ShowOptions) => toastStore.show('info', message, options),
  dismiss: (id: number) => toastStore.dismiss(id),
}

export type ToastApi = typeof toast

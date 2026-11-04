import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createToastStore } from './toastStore'

describe('toast store', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('adds toasts newest last with a unique id and their kind', () => {
    const store = createToastStore()
    store.show('success', 'Saved')
    store.show('error', 'Boom')
    const toasts = store.getSnapshot()
    expect(toasts.map((t) => [t.kind, t.message])).toEqual([
      ['success', 'Saved'],
      ['error', 'Boom'],
    ])
    expect(toasts[0].id).not.toBe(toasts[1].id)
  })

  it('dismisses a toast by id', () => {
    const store = createToastStore()
    const id = store.show('success', 'Saved')
    store.dismiss(id)
    expect(store.getSnapshot()).toEqual([])
  })

  it('auto-dismisses after its duration, errors staying longer than successes', () => {
    const store = createToastStore({ durations: { success: 1000, error: 3000, info: 1000 } })
    store.show('success', 'Saved')
    store.show('error', 'Boom')
    vi.advanceTimersByTime(1000)
    expect(store.getSnapshot().map((t) => t.message)).toEqual(['Boom'])
    vi.advanceTimersByTime(2000)
    expect(store.getSnapshot()).toEqual([])
  })

  it('keeps a toast with duration 0 until dismissed', () => {
    const store = createToastStore()
    store.show('info', 'Sticky', { duration: 0 })
    vi.advanceTimersByTime(60_000)
    expect(store.getSnapshot()).toHaveLength(1)
  })

  it('caps the stack, dropping the oldest', () => {
    const store = createToastStore({ max: 2 })
    store.show('success', 'one')
    store.show('success', 'two')
    store.show('success', 'three')
    expect(store.getSnapshot().map((t) => t.message)).toEqual(['two', 'three'])
  })

  it('notifies subscribers and stops after unsubscribing', () => {
    const store = createToastStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    store.show('success', 'Saved')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    store.clear()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('returns a stable snapshot between changes', () => {
    const store = createToastStore()
    store.show('success', 'Saved')
    expect(store.getSnapshot()).toBe(store.getSnapshot())
  })

  it('refreshes an identical visible toast instead of stacking a copy', () => {
    const store = createToastStore({ durations: { success: 1000, error: 3000, info: 1000 } })
    const first = store.show('error', 'Offline')
    vi.advanceTimersByTime(2000)
    const second = store.show('error', 'Offline')
    expect(second).toBe(first)
    expect(store.getSnapshot()).toHaveLength(1)
    expect(store.getSnapshot()[0].count).toBe(2)
    // The timer restarted: 2s later it is still there, 3s after the repeat it is gone.
    vi.advanceTimersByTime(2000)
    expect(store.getSnapshot()).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    expect(store.getSnapshot()).toEqual([])
  })

  it('stacks toasts that differ in kind or message', () => {
    const store = createToastStore()
    store.show('error', 'Offline')
    store.show('success', 'Offline')
    store.show('error', 'Other')
    expect(store.getSnapshot().map((t) => [t.kind, t.message, t.count])).toEqual([
      ['error', 'Offline', 1],
      ['success', 'Offline', 1],
      ['error', 'Other', 1],
    ])
  })
})

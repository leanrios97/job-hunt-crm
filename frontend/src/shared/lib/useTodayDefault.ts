import { useState } from 'react'
import { todayIso } from './format'

/**
 * State for a date input that defaults to "today" in the user's zone (see todayIso).
 * Until the user picks a date it holds no value of its own: `resolve()` reads today when
 * the action runs, so a page left open past midnight never sends yesterday's date.
 */
export function useTodayDefault() {
  const [picked, setPicked] = useState<string | null>(null)
  return {
    value: picked ?? todayIso(),
    set: (value: string) => setPicked(value),
    resolve: () => picked ?? todayIso(),
    reset: () => setPicked(null),
  }
}

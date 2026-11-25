import { useState } from 'react'
import { readStorage, writeStorage } from '../../../shared/lib'
import { parseStoredRunSources } from '../model/sources'
import type { SourceKey } from '../model/types'

const STORAGE_KEY = 'opportunities.runSources'

/** The sources "Search now" runs: a per-browser convenience (localStorage, guarded), all three by default. */
export function useRunSources() {
  const [selected, setSelected] = useState<SourceKey[]>(() => parseStoredRunSources(readStorage<unknown>(STORAGE_KEY, null)))
  const update = (next: readonly SourceKey[]) => {
    const value = parseStoredRunSources(next)
    setSelected(value)
    writeStorage(STORAGE_KEY, value)
  }
  return [selected, update] as const
}

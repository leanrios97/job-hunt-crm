import { createContext, useContext, useEffect } from 'react'
import type { TriageAction } from '../model/triage'

export type TriageHandler = (action: TriageAction) => void

/** Hands a card's handler to the list; returns the unregister function. */
export interface TriageSlot {
  register: (handler: TriageHandler) => () => void
}

/**
 * The inbox's keyboard reaches the selected card's actions through this slot: the card in the
 * detail pane registers its handler, the list calls it. Outside the triage layout there is none.
 */
export const TriageContext = createContext<TriageSlot | null>(null)

/** Registers `handler` as the target of the triage keys while the calling card is mounted. */
export function useTriageHandler(handler: TriageHandler, enabled: boolean) {
  const slot = useContext(TriageContext)
  useEffect(() => {
    if (!slot || !enabled) return
    return slot.register(handler)
  })
}

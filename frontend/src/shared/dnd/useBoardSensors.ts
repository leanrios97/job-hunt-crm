import { KeyboardSensor, PointerSensor, useSensor, useSensors, type KeyboardCoordinateGetter } from '@dnd-kit/core'

/** Pointer and keyboard sensors for a board; keyboard drags move with `coordinateGetter`. */
export function useBoardSensors(coordinateGetter: KeyboardCoordinateGetter) {
  return useSensors(
    // A small distance keeps plain clicks on the card's links and controls (e.g. a "move to" menu) working.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  )
}

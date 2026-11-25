import { pointerWithin, rectIntersection, type CollisionDetection } from '@dnd-kit/core'

// Keyboard drags have no pointer position, so fall back to rectangle overlap.
export const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length ? hits : rectIntersection(args)
}

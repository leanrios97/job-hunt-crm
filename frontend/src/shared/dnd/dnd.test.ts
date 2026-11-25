import { KeyboardSensor, PointerSensor, type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter } from '@dnd-kit/core'
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { buildAnnouncements, collisionDetection, makeColumnKeyboardCoordinates, useBoardSensors, type ColumnRoute } from '.'

const rect = (left: number, top: number, width = 100, height = 200): ClientRect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
})

// Three columns side by side (a wide screen) or stacked (a narrow one).
const SIDE_BY_SIDE = new Map([
  ['a', rect(0, 0)],
  ['b', rect(200, 0)],
  ['c', rect(400, 0)],
])
const STACKED = new Map([
  ['a', rect(0, 0)],
  ['b', rect(0, 300)],
  ['c', rect(0, 600)],
])

type GetterArgs = Parameters<KeyboardCoordinateGetter>[1]

function press(
  getter: KeyboardCoordinateGetter,
  code: string,
  { over = null, data = {}, rects = SIDE_BY_SIDE, card = rect(10, 20, 80, 40) }: { over?: string | null; data?: unknown; rects?: Map<string, ClientRect>; card?: ClientRect | null } = {},
) {
  const event = { code, preventDefault: vi.fn() } as unknown as KeyboardEvent
  const context = {
    active: { id: 'card', data: { current: data } },
    collisionRect: card,
    droppableRects: rects,
    over: over ? { id: over } : null,
  }
  const result = getter(event, { context, active: 'card', currentCoordinates: { x: 0, y: 0 } } as unknown as GetterArgs)
  return { result, prevented: (event.preventDefault as ReturnType<typeof vi.fn>).mock.calls.length > 0 }
}

describe('makeColumnKeyboardCoordinates (horizontal, the default)', () => {
  const getter = makeColumnKeyboardCoordinates(() => ({ columns: ['a', 'b', 'c'] }))

  it('moves to the next or previous column, centred on it', () => {
    expect(press(getter, 'ArrowRight', { over: 'a' }).result).toEqual({ x: 210, y: 0 })
    expect(press(getter, 'ArrowLeft', { over: 'c' }).result).toEqual({ x: 210, y: 0 })
  })

  it('stays inside the first and last column', () => {
    expect(press(getter, 'ArrowLeft', { over: 'a' }).result).toEqual({ x: 10, y: 0 })
    expect(press(getter, 'ArrowRight', { over: 'c' }).result).toEqual({ x: 410, y: 0 })
  })

  it('finds the starting column from the card position when nothing is under it', () => {
    expect(press(getter, 'ArrowRight', { card: rect(410, 20, 80, 40) }).result).toEqual({ x: 410, y: 0 })
    expect(press(getter, 'ArrowLeft', { card: rect(410, 20, 80, 40) }).result).toEqual({ x: 210, y: 0 })
  })

  it('ignores up/down and other keys without taking them over', () => {
    expect(press(getter, 'ArrowDown', { over: 'a' })).toEqual({ result: undefined, prevented: false })
    expect(press(getter, 'KeyA', { over: 'a' })).toEqual({ result: undefined, prevented: false })
  })

  it('skips columns that are not rendered', () => {
    const rects = new Map([
      ['a', rect(0, 0)],
      ['c', rect(400, 0)],
    ])
    expect(press(getter, 'ArrowRight', { over: 'a', rects }).result).toEqual({ x: 410, y: 0 })
  })

  it('reads the columns on every key press', () => {
    let columns = ['a', 'b']
    const live = makeColumnKeyboardCoordinates(() => ({ columns }))
    expect(press(live, 'ArrowRight', { over: 'b' }).result).toEqual({ x: 210, y: 0 })
    columns = ['a', 'b', 'c']
    expect(press(live, 'ArrowRight', { over: 'b' }).result).toEqual({ x: 410, y: 0 })
  })

  it('does nothing without a collision rect', () => {
    expect(press(getter, 'ArrowRight', { over: 'a', card: null })).toEqual({ result: undefined, prevented: false })
  })
})

describe('makeColumnKeyboardCoordinates (both axes)', () => {
  const routeOf = (data: unknown): ColumnRoute | null => (data as { route?: ColumnRoute }).route ?? null
  const getter = makeColumnKeyboardCoordinates(routeOf, { axes: 'both', yOffset: 8 })
  const data = { route: { columns: ['a', 'b', 'c'], origin: 'a' } }

  it('steps with every arrow, so stacked columns work too', () => {
    expect(press(getter, 'ArrowDown', { over: 'a', data, rects: STACKED }).result).toEqual({ x: 10, y: 308 })
    expect(press(getter, 'ArrowRight', { over: 'a', data, rects: STACKED }).result).toEqual({ x: 10, y: 308 })
    expect(press(getter, 'ArrowUp', { over: 'c', data, rects: STACKED }).result).toEqual({ x: 10, y: 308 })
    expect(press(getter, 'ArrowLeft', { over: 'c', data, rects: STACKED }).result).toEqual({ x: 10, y: 308 })
  })

  it('starts from the origin column when nothing is under the card', () => {
    const fromB = { route: { columns: ['a', 'b', 'c'], origin: 'b' } }
    expect(press(getter, 'ArrowDown', { data: fromB, rects: STACKED }).result).toEqual({ x: 10, y: 608 })
  })

  it('only visits the columns of the route', () => {
    const skipB = { route: { columns: ['a', 'c'], origin: 'a' } }
    expect(press(getter, 'ArrowDown', { over: 'a', data: skipB, rects: STACKED }).result).toEqual({ x: 10, y: 608 })
  })

  it('does nothing for a card without a route', () => {
    expect(press(getter, 'ArrowDown', { over: 'a', data: {} })).toEqual({ result: undefined, prevented: false })
  })

  it('takes over the arrow key it handles', () => {
    expect(press(getter, 'ArrowDown', { over: 'a', data, rects: STACKED }).prevented).toBe(true)
  })
})

describe('collisionDetection', () => {
  const containers = [{ id: 'a' }, { id: 'b' }]
  const args = (pointer: { x: number; y: number } | null, card: ClientRect) =>
    ({
      active: { id: 'card' },
      collisionRect: card,
      droppableRects: SIDE_BY_SIDE,
      droppableContainers: containers,
      pointerCoordinates: pointer,
    }) as unknown as Parameters<CollisionDetection>[0]

  it('uses the pointer position when there is one', () => {
    // The card overlaps "a" more, but the pointer is over "b".
    expect(collisionDetection(args({ x: 250, y: 10 }, rect(50, 0, 160, 40))).map((c) => c.id)).toEqual(['b'])
  })

  it('falls back to rectangle overlap for keyboard drags', () => {
    expect(collisionDetection(args(null, rect(210, 0, 80, 40))).map((c) => c.id)).toEqual(['b'])
  })
})

describe('buildAnnouncements', () => {
  const t = (key: string, options?: Record<string, unknown>) => `${key} ${JSON.stringify(options)}`
  const event = (overId?: string) => ({ active: { id: 7 }, over: overId ? { id: overId } : null }) as never

  it('builds each message from the key prefix, the title and the column label', () => {
    const a = buildAnnouncements({ t, keyPrefix: 'board.dnd', titleOf: (id) => `Card ${id}`, columnLabel: (c) => c.toUpperCase() })
    expect(a.onDragStart(event())).toBe('board.dnd.start {"title":"Card 7"}')
    expect(a.onDragOver?.(event('b'))).toBe('board.dnd.over {"title":"Card 7","column":"B"}')
    expect(a.onDragOver?.(event())).toBe('board.dnd.notOver {"title":"Card 7"}')
    expect(a.onDragEnd(event('b'))).toBe('board.dnd.end {"title":"Card 7","column":"B"}')
    expect(a.onDragEnd(event())).toBe('board.dnd.endNoTarget {"title":"Card 7"}')
    expect(a.onDragCancel(event())).toBe('board.dnd.cancel {"title":"Card 7"}')
  })

  it('names the column parameter as the messages expect', () => {
    const a = buildAnnouncements({ t, keyPrefix: 'x', titleOf: String, columnLabel: String, columnParam: 'status' })
    expect(a.onDragEnd(event('offer'))).toBe('x.end {"title":"7","status":"offer"}')
  })
})

describe('useBoardSensors', () => {
  it('sets up a pointer sensor with a small activation distance and a keyboard sensor with the getter', () => {
    const getter: KeyboardCoordinateGetter = () => undefined
    const { result } = renderHook(() => useBoardSensors(getter))
    expect(result.current).toHaveLength(2)
    const [pointer, keyboard] = result.current
    expect(pointer.sensor).toBe(PointerSensor)
    expect(pointer.options).toEqual({ activationConstraint: { distance: 5 } })
    expect(keyboard.sensor).toBe(KeyboardSensor)
    expect(keyboard.options).toEqual({ coordinateGetter: getter })
  })
})

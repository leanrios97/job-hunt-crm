/** A round axis maximum at or above `value` (1, 2, 2.5 or 5 times a power of ten). */
export function niceMax(value: number): number {
  if (value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10
  return step * power
}

export type Point = { x: number; y: number }

/**
 * Plot coordinates on a 0-100 square (y grows downwards, 100 is the zero baseline). Each
 * day sits at the centre of its own slot so a single day lands in the middle of the plot.
 */
export function linePoints(values: number[], max: number): Point[] {
  return values.map((value, index) => ({
    x: ((index + 0.5) / values.length) * 100,
    y: 100 - (value / max) * 100,
  }))
}

const round = (n: number) => Math.round(n * 100) / 100

/** An SVG path with one vertex per point. */
export function linePath(points: Point[]): string {
  return points.map((p, index) => `${index === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join('')
}

/**
 * The days that get an x-axis label: at most `maxTicks`, evenly spaced, always the first
 * and the last day. The one before the last is dropped when it would crowd it.
 */
export function xTickIndices(count: number, maxTicks = 6): number[] {
  if (count <= 0) return []
  const step = Math.max(1, Math.ceil((count - 1) / (maxTicks - 1)))
  const ticks: number[] = []
  for (let index = 0; index < count - 1; index += step) ticks.push(index)
  const last = count - 1
  if (ticks.length > 1 && last - ticks[ticks.length - 1] < step / 2) ticks.pop()
  if (ticks.at(-1) !== last) ticks.push(last)
  return ticks
}

import type { ReactNode } from 'react'
import type { Stage } from '../model/stage'

const sw = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 } as const
const ring = <circle cx="8" cy="8" r="6.2" {...sw} />

// Progress is encoded by fill (empty, quarter, half, three quarters, full, checked), so a stage
// never depends on hue alone.
const GLYPHS: Record<Stage | 'feed', ReactNode> = {
  draft: <circle cx="8" cy="8" r="6.2" {...sw} strokeDasharray="2.4 2.2" />,
  applied: (
    <>
      {ring}
      <path d="M8 8V2.6A5.4 5.4 0 0 1 13.4 8Z" fill="currentColor" />
    </>
  ),
  review: (
    <>
      {ring}
      <path d="M8 8V2.6A5.4 5.4 0 0 1 8 13.4Z" fill="currentColor" />
    </>
  ),
  interview: (
    <>
      {ring}
      <path d="M8 8V2.6A5.4 5.4 0 1 1 2.6 8Z" fill="currentColor" />
    </>
  ),
  test: <circle cx="8" cy="8" r="7" fill="currentColor" />,
  offer: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path
        d="M4.8 8.2l2.2 2.2 4.2-4.6"
        fill="none"
        stroke="var(--surface)"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  noreply: (
    <>
      {ring}
      <path d="M8 4.6V8l2.4 1.6" {...sw} strokeLinecap="round" />
    </>
  ),
  closed: (
    <>
      <rect x="1.8" y="1.8" width="12.4" height="12.4" rx="3" {...sw} />
      <path d="M5 8h6" {...sw} strokeLinecap="round" />
    </>
  ),
  feed: <path d="M1.5 2.5h13l-5 6v5l-3 1.2V8.5z" {...sw} strokeWidth={1.5} strokeLinejoin="round" />,
}

/**
 * 16px stage symbol in the stage color (`--sc`), or in the text color with `inheritColor`;
 * decorative, the text next to it names the stage.
 */
export function StageGlyph({
  stage,
  className = '',
  inheritColor = false,
}: {
  stage: Stage | 'feed'
  className?: string
  inheritColor?: boolean
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
      className={`st-${stage} shrink-0 ${className}`}
      style={inheritColor ? undefined : { color: 'var(--sc)' }}
    >
      {GLYPHS[stage]}
    </svg>
  )
}

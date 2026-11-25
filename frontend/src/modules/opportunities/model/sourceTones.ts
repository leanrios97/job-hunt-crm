import type { SourceKey } from './types'

export interface SourceTone {
  /** The badge: dark text on a light tint of the hue (contrast well above 4.5:1). */
  badge: string
  /** The card's left accent. */
  border: string
}

/** One clearly different hue per source; the label text always goes with it (never color alone). */
export const SOURCE_TONES: Record<SourceKey, SourceTone> = {
  getonboard: { badge: 'bg-violet-100 text-violet-900 ring-violet-300', border: 'border-l-violet-500' },
  linkedin: { badge: 'bg-blue-100 text-blue-900 ring-blue-300', border: 'border-l-blue-500' },
  linkedin_post: { badge: 'bg-teal-100 text-teal-900 ring-teal-300', border: 'border-l-teal-500' },
}

/** Any other source (a new one the UI does not know yet): neutral gray. */
const UNKNOWN_TONE: SourceTone = { badge: 'bg-slate-100 text-slate-800 ring-slate-300', border: 'border-l-slate-400' }

export function sourceTone(source: string): SourceTone {
  return Object.hasOwn(SOURCE_TONES, source) ? SOURCE_TONES[source as SourceKey] : UNKNOWN_TONE
}

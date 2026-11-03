import type { StatusColor } from '../api/types'

// Full class strings (not built from the color name) so Tailwind keeps them in the build.
export const STATUS_TONES: Record<StatusColor, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-300',
  zinc: 'bg-zinc-100 text-zinc-600 ring-zinc-300',
  sky: 'bg-sky-50 text-sky-800 ring-sky-300',
  indigo: 'bg-indigo-50 text-indigo-800 ring-indigo-300',
  violet: 'bg-violet-50 text-violet-800 ring-violet-300',
  teal: 'bg-teal-50 text-teal-800 ring-teal-300',
  emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  emerald_solid: 'bg-emerald-600 text-white ring-emerald-700',
  amber: 'bg-amber-50 text-amber-800 ring-amber-300',
  orange: 'bg-orange-50 text-orange-800 ring-orange-300',
  red: 'bg-red-50 text-red-800 ring-red-300',
  rose: 'bg-rose-50 text-rose-800 ring-rose-300',
}

export function statusTone(color: StatusColor | undefined): string {
  return (color && STATUS_TONES[color]) || STATUS_TONES.slate
}

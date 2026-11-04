import { describe, expect, it } from 'vitest'
import { statusTone } from '../../catalogs'
import { PROSPECT_STATUS_COLORS } from './tones'

describe('PROSPECT_STATUS_COLORS', () => {
  it('keeps the badge classes the prospects pipeline always had', () => {
    expect(statusTone(PROSPECT_STATUS_COLORS.researched)).toBe('bg-slate-100 text-slate-700 ring-slate-300')
    expect(statusTone(PROSPECT_STATUS_COLORS.follow_up_2)).toBe('bg-violet-50 text-violet-800 ring-violet-300')
    expect(statusTone(PROSPECT_STATUS_COLORS.closed)).toBe('bg-zinc-100 text-zinc-600 ring-zinc-300')
  })
})

import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../../shared/i18n'
import { SOURCES } from '../model/types'
import { SOURCE_TONES, sourceTone } from '../model/sourceTones'
import { SourceBadge } from './SourceBadge'

beforeEach(() => i18n.changeLanguage('es'))
afterEach(() => i18n.changeLanguage('en'))

describe('SourceBadge', () => {
  it.each([
    ['getonboard', 'Get on Board', 'violet'],
    ['linkedin', 'LinkedIn Jobs', 'blue'],
    ['linkedin_post', 'LinkedIn Posts', 'teal'],
  ])('shows %s with its label and its own hue', (source, label, hue) => {
    render(<SourceBadge source={source} />)
    const badge = screen.getByText(label)
    expect(badge).toHaveAttribute('data-source', source)
    // Dark text on a light tint of the same hue: well above 4.5:1.
    expect(badge.className).toContain(`bg-${hue}-100`)
    expect(badge.className).toContain(`text-${hue}-900`)
  })

  it('gives every known source a different color', () => {
    const tones = SOURCES.map((s) => SOURCE_TONES[s].badge)
    expect(new Set(tones).size).toBe(SOURCES.length)
    const borders = SOURCES.map((s) => SOURCE_TONES[s].border)
    expect(new Set(borders).size).toBe(SOURCES.length)
  })

  it('shows an unknown source in neutral gray, with its raw key as the label', () => {
    render(<SourceBadge source="indeed" />)
    const badge = screen.getByText('indeed')
    expect(badge).toHaveAttribute('data-source', 'indeed')
    expect(badge.className).toContain('bg-slate-100')
    expect(badge.className).toContain('text-slate-800')
    expect(sourceTone('indeed').border).toBe('border-l-slate-400')
  })
})

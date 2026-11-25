import { describe, expect, it } from 'vitest'
import { englishBadgeText, MAX_ENGLISH_LEVELS, maxEnglishLabel } from './english'

describe('englishBadgeText', () => {
  it('names the level a posting requires', () => {
    expect(englishBadgeText('B2', 'en')).toBe('English: B2')
    expect(englishBadgeText('A1', 'en')).toBe('English: A1')
    expect(englishBadgeText('C2', 'es')).toBe('Inglés: C2')
  })

  it('flags English required without a stated level', () => {
    expect(englishBadgeText('unspecified', 'en')).toBe('English required (level not stated)')
    expect(englishBadgeText('unspecified', 'es')).toBe('Inglés requerido (nivel no indicado)')
  })

  it('shows nothing when English is not required or not analyzed', () => {
    expect(englishBadgeText('none', 'en')).toBeNull()
    expect(englishBadgeText('', 'en')).toBeNull()
    expect(englishBadgeText(undefined, 'en')).toBeNull()
  })
})

describe('maxEnglishLabel', () => {
  it('labels every option the backend accepts', () => {
    expect(MAX_ENGLISH_LEVELS).toEqual(['any', 'none', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'])
    expect(maxEnglishLabel('any', 'en')).toBe('Any level (no filter)')
    expect(maxEnglishLabel('none', 'en')).toBe('No English required')
    expect(maxEnglishLabel('A2', 'en')).toBe('A2')
    expect(maxEnglishLabel('any', 'es')).toBe('Cualquier nivel (sin filtro)')
  })
})

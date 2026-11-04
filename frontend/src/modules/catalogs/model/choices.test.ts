import { describe, expect, it } from 'vitest'
import { makeCatalogChoice } from '../../../test/fixtures'
import i18n from '../../../shared/i18n'
import { choiceLabel, selectableOptions, translateChoices } from './choices'

const catalog = [
  makeCatalogChoice('ghosted'),
  makeCatalogChoice('brand_new', { label: 'Brand new status' }),
  makeCatalogChoice('rejected', { label: 'Turned down' }),
]

describe('choiceLabel', () => {
  it('translates a built-in with a blank label by its key in the active language', async () => {
    await i18n.changeLanguage('es')
    expect(choiceLabel('status', 'ghosted', catalog)).toBe('Sin respuesta')
    await i18n.changeLanguage('en')
    expect(choiceLabel('status', 'ghosted', catalog)).toBe('Ghosted')
  })

  it('shows a user-created item by its label', async () => {
    await i18n.changeLanguage('es')
    expect(choiceLabel('status', 'brand_new', catalog)).toBe('Brand new status')
  })

  it('lets a label typed in Settings override the built-in translation', async () => {
    await i18n.changeLanguage('es')
    expect(choiceLabel('status', 'rejected', catalog)).toBe('Turned down')
  })

  it('keeps translation-first for fixed choices like event types', async () => {
    await i18n.changeLanguage('es')
    expect(choiceLabel('event_type', 'note', [{ value: 'note', label: 'Note' }])).toBe('Nota')
  })

  it('falls back to the raw value when nothing else exists', () => {
    expect(choiceLabel('source', 'mystery', [])).toBe('mystery')
  })
})

describe('translateChoices', () => {
  it('relabels every option while keeping values and flags', async () => {
    await i18n.changeLanguage('es')
    expect(translateChoices('status', catalog).map((c) => [c.value, c.label])).toEqual([
      ['ghosted', 'Sin respuesta'],
      ['brand_new', 'Brand new status'],
      ['rejected', 'Turned down'],
    ])
  })
})

describe('selectableOptions', () => {
  const items = [makeCatalogChoice('a'), makeCatalogChoice('b', { is_active: false }), makeCatalogChoice('c')]

  it('offers only active items', () => {
    expect(selectableOptions(items).map((o) => o.value)).toEqual(['a', 'c'])
  })

  it("keeps the current value even when it was deactivated, in catalog order", () => {
    expect(selectableOptions(items, 'b').map((o) => o.value)).toEqual(['a', 'b', 'c'])
  })
})

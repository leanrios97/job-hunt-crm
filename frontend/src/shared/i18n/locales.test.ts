import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import es from './locales/es.json'

function flatKeys(node: unknown, prefix = ''): string[] {
  if (!node || typeof node !== 'object') return [prefix]
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => flatKeys(value, prefix ? `${prefix}.${key}` : key))
}

describe('locales', () => {
  // Keys are typed against en.json only (TranslationKey), so this guards the Spanish side,
  // including every successMessage/errorMessage used in mutation meta.
  it('has the same keys in Spanish and English', () => {
    const english = new Set(flatKeys(en))
    const spanish = new Set(flatKeys(es))
    expect([...english].filter((key) => !spanish.has(key))).toEqual([])
    expect([...spanish].filter((key) => !english.has(key))).toEqual([])
  })
})

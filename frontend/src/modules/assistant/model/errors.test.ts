import { describe, expect, it } from 'vitest'
import en from '../../../shared/i18n/locales/en.json'
import es from '../../../shared/i18n/locales/es.json'
import { ERROR_CODES, isErrorCode } from './errors'

function keyPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') return [prefix]
  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key))
}

describe('assistant translations', () => {
  it('have the same keys in English and Spanish', () => {
    expect(keyPaths(es.assistant).sort()).toEqual(keyPaths(en.assistant).sort())
  })

  it('cover every error code, and nothing else besides the default', () => {
    const translated = Object.keys(en.assistant.errors).filter((key) => key !== 'default')
    expect(translated.sort()).toEqual([...ERROR_CODES].sort())
  })
})

describe('isErrorCode', () => {
  it('accepts known codes only', () => {
    expect(isErrorCode('busy')).toBe(true)
    expect(isErrorCode('mystery')).toBe(false)
    expect(isErrorCode(undefined)).toBe(false)
  })
})

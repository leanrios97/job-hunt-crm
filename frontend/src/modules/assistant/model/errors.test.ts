import { describe, expect, it } from 'vitest'
import en from '../../../shared/i18n/locales/en.json'
import es from '../../../shared/i18n/locales/es.json'
import { ERROR_CODES, failureForResponse, isErrorCode } from './errors'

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

describe('failureForResponse', () => {
  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  it('maps a proxy 503 or 504 without JSON by its status', async () => {
    expect(await failureForResponse(new Response('<html>Service Unavailable</html>', { status: 503 }))).toEqual({
      code: 'unavailable',
    })
    expect(await failureForResponse(new Response('<html>Gateway Timeout</html>', { status: 504 }))).toEqual({
      code: 'timeout',
    })
  })

  it('says not_configured only when the body does', async () => {
    expect(await failureForResponse(json({ code: 'not_configured', detail: 'Set ANTHROPIC_API_KEY' }, 503))).toEqual({
      code: 'not_configured',
    })
  })

  it('reads whether a turn that ran had written', async () => {
    expect(await failureForResponse(json({ code: 'unavailable', mutated: true }, 503))).toEqual({
      code: 'unavailable',
      mutated: true,
    })
  })

  it('ignores a mutated that is not a boolean, and an unknown code', async () => {
    expect(await failureForResponse(json({ code: 'mystery', mutated: 'yes' }, 502))).toEqual({ code: 'api_error' })
  })
})

describe('isErrorCode', () => {
  it('accepts known codes only', () => {
    expect(isErrorCode('busy')).toBe(true)
    expect(isErrorCode('mystery')).toBe(false)
    expect(isErrorCode(undefined)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { safeHref } from './safeHref'

describe('safeHref', () => {
  it.each(['https://www.getonbrd.com/jobs/a?x=1', 'http://example.com', 'HTTPS://Example.com/path'])('keeps the http(s) URL %s', (url) => {
    expect(safeHref(url)).toBe(url)
  })

  it.each([
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '//evil.example/x',
    '/relative/path',
    'example.com',
    'https://',
    '',
  ])('refuses %j', (url) => {
    expect(safeHref(url)).toBeUndefined()
  })

  it('refuses missing values', () => {
    expect(safeHref(null)).toBeUndefined()
    expect(safeHref(undefined)).toBeUndefined()
  })
})

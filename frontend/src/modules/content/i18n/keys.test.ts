import { describe, expect, it } from 'vitest'
import es from './es.json'

// Every non-test source file of the module, as text (Vite inlines them at build time of the test).
const files = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../testing.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const lookup = (key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), es)

const used = Object.entries(files).flatMap(([file, text]) => {
  // t('a.b') / translate('a.b') with a literal key, and t(`a.${x}`) with a literal prefix.
  const literal = [...text.matchAll(/\b(?:t|translate)\(\s*'([\w.]+)'/g)].map((m) => ({ file, key: m[1], dynamic: false }))
  const prefixed = [...text.matchAll(/\bt\(\s*`([\w.]+)\.\$\{/g)].map((m) => ({ file, key: m[1], dynamic: true }))
  // Keys chosen with a ternary, e.g. t(ok ? 'common.required' : 'metrics.invalid').
  const ternary = [...text.matchAll(/\bt\([^)]*\?\s*'([\w.]+)'\s*:\s*'([\w.]+)'/g)].flatMap((m) => [m[1], m[2]]).map((key) => ({ file, key, dynamic: false }))
  return [...literal, ...prefixed, ...ternary]
})

describe('content i18n resources', () => {
  it('finds the keys the code uses', () => {
    expect(Object.keys(files).length).toBeGreaterThan(20)
    expect(used.length).toBeGreaterThan(100)
  })

  it('define every key used in code (a missing one would render the raw key)', () => {
    const missing = used.filter(({ key, dynamic }) => (dynamic ? typeof lookup(key) !== 'object' : typeof lookup(key) !== 'string'))
    expect(missing.map((m) => `${m.file}: ${m.key}`)).toEqual([])
  })

  it('have no empty text', () => {
    const empty: string[] = []
    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') {
        if (!node.trim()) empty.push(path)
      } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k)
      }
    }
    walk(es, '')
    expect(empty).toEqual([])
  })
})

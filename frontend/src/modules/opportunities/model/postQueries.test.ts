import { describe, expect, it } from 'vitest'
import { analyzePostQueries, MAX_POST_QUERIES, MAX_POST_QUERY_LENGTH } from './postQueries'

describe('analyzePostQueries', () => {
  it('trims, drops blank lines and repeats, keeping the order', () => {
    const result = analyzePostQueries('  hiring python \n\n hiring python\nhiring react  \n')
    expect(result.queries).toEqual(['hiring python', 'hiring react'])
    expect(result.tooMany).toBe(false)
    expect(result.tooLong).toEqual([])
  })

  it('an empty text means no phrases (automatic queries)', () => {
    expect(analyzePostQueries('').queries).toEqual([])
    expect(analyzePostQueries(' \n  \n').queries).toEqual([])
  })

  it('flags more than the allowed number of phrases', () => {
    const many = Array.from({ length: MAX_POST_QUERIES + 1 }, (_, i) => `phrase ${i}`).join('\n')
    expect(analyzePostQueries(many).tooMany).toBe(true)
    expect(analyzePostQueries(many.split('\n').slice(0, MAX_POST_QUERIES).join('\n')).tooMany).toBe(false)
  })

  it('flags a phrase that is too long, by its line', () => {
    const text = `ok\n${'x'.repeat(MAX_POST_QUERY_LENGTH + 1)}\n${'y'.repeat(MAX_POST_QUERY_LENGTH)}`
    expect(analyzePostQueries(text).tooLong).toEqual([2])
  })

  it('softly flags a phrase with more than five boolean operators', () => {
    const five = 'a AND b OR c NOT d AND e OR f'
    const six = `${five} AND g`
    expect(analyzePostQueries(five).manyOperators).toEqual([])
    expect(analyzePostQueries(`fine\n${six}`).manyOperators).toEqual([2])
  })

  it('counts lowercase operators too, like the backend does (case-insensitive)', () => {
    expect(analyzePostQueries('a and b or c not d and e or f').manyOperators).toEqual([])
    expect(analyzePostQueries('a and b or c not d and e or f and g').manyOperators).toEqual([1])
    expect(analyzePostQueries('a And b Or c nOt d aNd e oR f and g').manyOperators).toEqual([1])
    // Not an operator: the word has to stand alone.
    expect(analyzePostQueries('brand orange android notion candy order').manyOperators).toEqual([])
  })

  it('counts the same operators on every call (a shared global regex must not keep state)', () => {
    const text = 'a and b or c not d and e or f and g'
    expect(analyzePostQueries(text).manyOperators).toEqual([1])
    expect(analyzePostQueries(text).manyOperators).toEqual([1])
  })
})

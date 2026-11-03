import { describe, expect, it } from 'vitest'
import { createSseParser, type AssistantEvent } from './sse'

function collect() {
  const events: AssistantEvent[] = []
  const parser = createSseParser((event) => events.push(event))
  return { events, parser }
}

const frame = (event: AssistantEvent) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`

describe('createSseParser', () => {
  it('parses several events from one chunk', () => {
    const { events, parser } = collect()
    parser.push(frame({ type: 'status', tool: 'search_companies' }) + frame({ type: 'token', text: 'Hi' }))
    expect(events).toEqual([
      { type: 'status', tool: 'search_companies' },
      { type: 'token', text: 'Hi' },
    ])
  })

  it('reassembles an event split across chunks, even mid-line', () => {
    const { events, parser } = collect()
    const raw = frame({ type: 'token', text: 'Hola, ¿qué tal?' }) + frame({ type: 'done', mutated: true })
    for (const piece of [raw.slice(0, 5), raw.slice(5, 23), raw.slice(23, 40), raw.slice(40)]) parser.push(piece)
    expect(events).toEqual([
      { type: 'token', text: 'Hola, ¿qué tal?' },
      { type: 'done', mutated: true },
    ])
  })

  it('waits for the blank line before emitting', () => {
    const { events, parser } = collect()
    parser.push('event: token\ndata: {"type":"token","text":"a"}\n')
    expect(events).toEqual([])
    parser.push('\n')
    expect(events).toHaveLength(1)
  })

  it('accepts CRLF line endings and ignores comments and malformed data', () => {
    const { events, parser } = collect()
    parser.push(': keep-alive\r\n\r\n')
    parser.push('event: token\r\ndata: not json\r\n\r\n')
    parser.push('event: error\r\ndata: {"type":"error","code":"auth","message":"x"}\r\n\r\n')
    expect(events).toEqual([{ type: 'error', code: 'auth', message: 'x' }])
  })

  it('flush emits a final event without a trailing blank line', () => {
    const { events, parser } = collect()
    parser.push('data: {"type":"done","mutated":false}')
    parser.flush()
    expect(events).toEqual([{ type: 'done', mutated: false }])
  })
})

describe('createSseParser with CRLF split across chunks', () => {
  it('does not read a split CRLF as two line breaks', () => {
    const { events, parser } = collect()
    parser.push('data: {"type":"token","text":"a"}\r')
    parser.push('\ndata: ignored-continuation\r\n\r\n')
    // Both data lines belong to one event, so the joined payload is not valid JSON.
    expect(events).toEqual([])
  })
})

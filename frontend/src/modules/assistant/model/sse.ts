/** Events of POST /api/assistant/chat/ (see backend/assistant/service.py). */
export type AssistantEvent =
  | { type: 'status'; tool: string }
  | { type: 'token'; text: string }
  // `message` is English diagnostics for devtools; the UI shows the translated `code`.
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; mutated: boolean }

/** Any event carrying its own `type`; other streams (the interview) add their own events. */
export interface SseEvent {
  type: string
}

/**
 * Incremental Server-Sent Events parser. Network chunks can end anywhere (mid-line,
 * mid-event), so text is buffered until a blank line closes the event. Only `data:`
 * lines matter: each payload is JSON carrying its own `type`.
 */
export function createSseParser<E extends SseEvent = AssistantEvent>(onEvent: (event: E) => void) {
  let buffer = ''
  // A chunk ending in a carriage return may be half of a CRLF: decide with the next one.
  let carry = ''

  function emit(block: string) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n')
    if (!data) return
    try {
      const event = JSON.parse(data) as E
      if (event && typeof event.type === 'string') onEvent(event)
    } catch {
      // A malformed event is skipped; the stream goes on.
    }
  }

  return {
    push(chunk: string) {
      let text = carry + chunk
      carry = text.endsWith('\r') ? '\r' : ''
      if (carry) text = text.slice(0, -1)
      buffer += text.replace(/\r\n?/g, '\n')
      let end = buffer.indexOf('\n\n')
      while (end !== -1) {
        emit(buffer.slice(0, end))
        buffer = buffer.slice(end + 2)
        end = buffer.indexOf('\n\n')
      }
    },
    flush() {
      buffer += carry.replace('\r', '\n')
      carry = ''
      if (buffer.trim()) emit(buffer)
      buffer = ''
    },
  }
}

/** Feeds the body to `onEvent` until it ends or `signal` aborts. Returns whether `done` arrived. */
export async function readSseStream<E extends SseEvent = AssistantEvent>(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onEvent: (event: E) => void,
) {
  let sawDone = false
  const parser = createSseParser<E>((event) => {
    if (event.type === 'done') sawDone = true
    onEvent(event)
  })
  const reader = body.getReader()
  signal.addEventListener('abort', () => void reader.cancel().catch(() => undefined), { once: true })
  const decoder = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done || signal.aborted) break
    parser.push(decoder.decode(value, { stream: true }))
  }
  parser.push(decoder.decode())
  parser.flush()
  return sawDone
}

/** Events of POST /api/assistant/chat/ (see backend/assistant/service.py). */
export type AssistantEvent =
  | { type: 'status'; tool: string }
  | { type: 'token'; text: string }
  // `message` is English diagnostics for devtools; the UI shows the translated `code`.
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; mutated: boolean }

/**
 * Incremental Server-Sent Events parser. Network chunks can end anywhere (mid-line,
 * mid-event), so text is buffered until a blank line closes the event. Only `data:`
 * lines matter: each payload is JSON carrying its own `type`.
 */
export function createSseParser(onEvent: (event: AssistantEvent) => void) {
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
      const event = JSON.parse(data) as AssistantEvent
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

import type { AssistantEvent } from '../components/assistant/sse'

/** A text/event-stream Response whose events the test pushes one by one. */
export function sseStream() {
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
  })
  return {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    send(event: AssistantEvent) {
      controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`))
    },
    close() {
      controller.close()
    },
  }
}

/** A finished stream with the given events. */
export function sseResponse(...events: AssistantEvent[]): Response {
  const stream = sseStream()
  events.forEach((event) => stream.send(event))
  stream.close()
  return stream.response
}

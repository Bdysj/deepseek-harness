/** Coalesce concurrent one-shot requests inside one immutable provider snapshot. */
import type { StreamChunk } from '@deepseek-ai/dsh-llm'

interface Flight {
  controller: AbortController
  result: Promise<StreamChunk[]>
  subscribers: number
  usageClaimed: boolean
}

/** Each waiting Session owns cancellation. The last departure stops transport. */
export class InFlightRequests {
  private readonly active = new Map<string, Flight>()

  /**
   * Join only while the provider is running. Each consumer replays a private
   * copy of the answer and exactly one live consumer receives provider usage.
   * @param key - digest of the scope and fully converted request.
   * @param signal - cancellation for this subscriber.
   * @param send - start the single provider call under its own signal.
   * @returns chunks for this caller's independent model stream.
   */
  async * join(
    key: string,
    signal: AbortSignal,
    send: (signal: AbortSignal) => AsyncIterable<StreamChunk>,
  ): AsyncGenerator<StreamChunk> {
    signal.throwIfAborted()
    const flight = this.active.get(key) ?? this.start(key, send)
    flight.subscribers++
    const cancelled = Promise.withResolvers<never>()
    const abort = () => { cancelled.reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
    try {
      const chunks = await Promise.race([flight.result, cancelled.promise])
      for (const chunk of chunks) {
        signal.throwIfAborted()
        if (chunk.type === 'usage') {
          if (flight.usageClaimed) continue
          flight.usageClaimed = true
        }
        yield structuredClone(chunk)
      }
    } finally {
      signal.removeEventListener('abort', abort)
      if (--flight.subscribers === 0 && this.active.get(key) === flight) {
        this.active.delete(key)
        flight.controller.abort(signal.reason)
      }
    }
  }

  private start(key: string, send: (signal: AbortSignal) => AsyncIterable<StreamChunk>): Flight {
    const controller = new AbortController()
    const result = Promise.resolve().then(async () => {
      controller.signal.throwIfAborted()
      const chunks: StreamChunk[] = []
      for await (const chunk of send(controller.signal)) chunks.push(chunk)
      return chunks
    }).finally(() => {
      if (this.active.get(key)?.controller === controller) this.active.delete(key)
    })
    const flight = { controller, result, subscribers: 0, usageClaimed: false }
    this.active.set(key, flight)
    return flight
  }
}

/** Transport-level checks for concurrent sibling summaries. */
import { afterEach, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { ReasoningEffortId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '../src/adapter.ts'
import { resolveProfiles } from '../src/config.ts'
import { InFlightRequests } from '../src/in-flight.ts'
import { memoryAuth } from './auth-double.ts'
import { closeMockServers, mockServer } from './mock-server.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    compaction: true
  }
}

afterEach(closeMockServers)

type SessionId = NonNullable<GenerateOptions['sessionId']>

function request(id: string): GenerateOptions {
  return {
    provider: 'openai', model: 'test', purpose: 'compaction',
    sharedRequestParent: brandString<SessionId>('parent'), sessionId: brandString<SessionId>(id),
    reasoningEffort: ReasoningEffortId('high'),
    messages: [{ role: 'user', content: [{ type: 'text', text: 'remember port 9052' }] }],
  }
}

async function collect(source: AsyncIterable<StreamChunk>) {
  const result: StreamChunk[] = []
  for await (const chunk of source) result.push(chunk)
  return result
}

it('shares equal sibling inputs only, accounts once, and forgets settled requests', async () => {
  const item = { type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text: '9052', annotations: [] }] }
  const events = [
    JSON.stringify({ type: 'response.created', response: { id: 'test' } }),
    JSON.stringify({ type: 'response.output_item.added', output_index: 0, item }),
    JSON.stringify({ type: 'response.output_item.done', output_index: 0, item }),
    JSON.stringify({ type: 'response.completed', response: {
      id: 'test', status: 'completed', output: [item], usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 },
    } }),
  ]
  const server = await mockServer(Array.from({ length: 12 }, () => ({ events })))
  const profiles = resolveProfiles({ openai: {
    baseURL: server.url, api: 'openai-responses',
    models: [{ id: 'test', reasoningEfforts: { high: 'high', xhigh: 'xhigh' } }],
  } })
  const resolveApiKey = vi.fn(async () => 'test')
  const adapter = new PiAiAdapter({
    profiles: () => profiles, auth: memoryAuth(), resolveApiKey,
    prepareHeaders: (r, headers) => {
      if (r.sessionId === 'custom') headers.set('x-fixture', 'custom')
      return headers
    },
  })
  const requests: GenerateOptions[] = [
    request('a'), request('b'), { ...request('c'), sharedRequestParent: brandString<SessionId>('other') },
    { ...request('d'), reasoningEffort: ReasoningEffortId('xhigh') },
    { ...request('e'), messages: [{ role: 'user', content: [{ type: 'text', text: 'changed' }] }] },
    request('custom'), { ...request('g'), maxTokens: 512 },
    { ...request('h'), tools: [{ name: 'check', description: 'check', parameters: { type: 'object' } }] },
  ]
  const results = await Promise.all(requests.map(options => collect(adapter.stream(options))))
  expect(server.requests).toHaveLength(7)
  for (const chunks of results) expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
  expect(results.flat().filter(c => c.type === 'usage')).toHaveLength(7)
  expect(results[0]?.filter(c => c.type !== 'usage')).toEqual(results[1]?.filter(c => c.type !== 'usage'))
  await collect(adapter.stream(request('again')))
  expect(server.requests).toHaveLength(8)

  const conversation = request('conversation')
  delete conversation.purpose
  const root = request('root')
  delete root.sharedRequestParent
  resolveApiKey.mockResolvedValueOnce('separate-test-key')
  await Promise.all([request('another-key'), request('normal-key'), conversation, root].map(options => collect(adapter.stream(options))))
  expect(server.requests).toHaveLength(12)
})

it('keeps the transport alive when the initiator cancels and transfers usage to a survivor', async () => {
  const flights = new InFlightRequests()
  const gate = Promise.withResolvers<undefined>()
  const send = vi.fn(async function* (signal: AbortSignal): AsyncGenerator<StreamChunk> {
    await gate.promise
    signal.throwIfAborted()
    yield { type: 'usage', usage: { inputTokens: 11, outputTokens: 2 } }
  })
  const leader = new AbortController()
  const first = collect(flights.join('same', leader.signal, send))
  const second = collect(flights.join('same', new AbortController().signal, send))
  leader.abort('cancel one')
  await expect(first).rejects.toBe('cancel one')
  gate.resolve(undefined)
  await expect(second).resolves.toEqual([{ type: 'usage', usage: { inputTokens: 11, outputTokens: 2 } }])
  expect(send).toHaveBeenCalledTimes(1)
})

it('aborts an abandoned request and allows retry after failure', async () => {
  const flights = new InFlightRequests()
  const started = Promise.withResolvers<undefined>()
  const stopped = Promise.withResolvers<undefined>()
  const controller = new AbortController()
  const pending = collect(flights.join('k', controller.signal, async function* (signal) {
    signal.addEventListener('abort', () => { stopped.resolve(undefined) }, { once: true })
    started.resolve(undefined)
    await stopped.promise
    signal.throwIfAborted()
  }))
  await started.promise
  controller.abort('left')
  await expect(pending).rejects.toBe('left')
  await stopped.promise
  const signal = new AbortController().signal
  await expect(collect(flights.join('k', signal, async function* () { throw new Error('failed') }))).rejects.toThrow('failed')
  await expect(collect(flights.join('k', signal, async function* () {
    yield { type: 'finish', reason: { kind: 'stop' } }
  }))).resolves.toHaveLength(1)
})

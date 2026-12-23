import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { userAgent } from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { getBuiltinModels } from '@earendil-works/pi-ai/providers/all'
import { discoverModels } from '../src/discovery.ts'
import type { ModelDiscoveryPolicy, PiAiProviderProfile } from '../src/config.ts'

vi.mock('node:timers/promises', { spy: true })

const servers: Server[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  vi.useRealTimers()
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => {
    server.close(() => { resolve() })
    server.closeAllConnections()
  })))
})

interface ListingServer {
  url: string
  paths: string[]
  methods: (string | undefined)[]
  headers: IncomingMessage['headers'][]
}

/**
 * A stand-in provider that answers one scripted `GET /models`. `chunks` writes
 * without a declared length, which is how a real streamed reply arrives.
 */
interface StaticReply {
  status?: number
  body?: string
  chunks?: string[]
}

async function listingServer(behavior: StaticReply | ((response: ServerResponse, count: number) => void)): Promise<ListingServer> {
  const paths: string[] = []
  const methods: (string | undefined)[] = []
  const headers: IncomingMessage['headers'][] = []
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    paths.push(request.url ?? '')
    methods.push(request.method)
    headers.push(request.headers)
    if (typeof behavior === 'function') { behavior(response, paths.length); return }
    if (behavior.chunks !== undefined) {
      // No declared length: the ceiling has to hold on what is read.
      response.writeHead(behavior.status ?? 200, { 'content-type': 'application/json' })
      for (const chunk of behavior.chunks) response.write(chunk)
      response.end()
      return
    }
    const body = behavior.body ?? '{}'
    response.writeHead(behavior.status ?? 200, {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
    })
    response.end(body)
  })
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')
  return { url: `http://127.0.0.1:${address.port}`, paths, methods, headers }
}

/** A dormant mount by default; individual tests may install routes or tune their discovery budget. */
async function harness(config: {
  providers?: Record<string, PiAiProviderProfile>
  modelDiscovery?: Partial<ModelDiscoveryPolicy>
} = {}): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(LlmPiAi, config)
  return ctx
}

const FAST_RETRY = { modelDiscovery: { initialDelayMs: 1, maxDelayMs: 1 } }

function reply(response: ServerResponse, body: object, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

describe('disclosed reasoning levels', () => {
  const effort = (...levels: string[]) => ({
    supported: true,
    ...Object.fromEntries(['low', 'medium', 'high', 'xhigh', 'max'].map(level => [level, { supported: levels.includes(level) }])),
  })

  it('reads Anthropic effort support for models the catalog does not describe', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [
      { id: 'fixture-model-full', capabilities: { effort: effort('max', 'low', 'medium', 'high', 'xhigh') } },
      { id: 'fixture-model-partial', capabilities: { effort: effort('low', 'high') } },
      { id: 'claude-opus-5-5', capabilities: { effort: effort('low') } },
      { id: 'no-effort', capabilities: { effort: { supported: false, low: { supported: false }, xhigh: null } } },
      { id: 'null-effort', capabilities: { effort: null } },
    ] }) })
    const models = await discoverModels({ api: 'anthropic-messages', baseURL: server.url })
    expect(models.map(model => [model.id, model.reasoningEfforts])).toEqual([
      ['fixture-model-full', ['low', 'medium', 'high', 'xhigh', 'max']],
      ['fixture-model-partial', ['low', 'high']],
      ['claude-opus-5-5', undefined],
      ['no-effort', undefined],
      ['null-effort', undefined],
    ])
  })

  it('reads supported_reasoning_levels as objects or names and drops unknown ones', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [
      { id: 'house-a', supported_reasoning_levels: [{ effort: 'none' }, { effort: 'low' }, { effort: 'max' }, { effort: 'ultra' }] },
      { id: 'house-b', supported_reasoning_levels: ['high', 'minimal', null, 7] },
      { id: 'house-c', supported_reasoning_levels: [] },
      { id: 'house-d', supported_reasoning_levels: 'high' },
    ] }) })
    const ctx = await harness()
    const models = await ctx.llm.discoverModels('llm-pi-ai', { api: 'openai-completions', baseURL: server.url })
    expect(models.map(model => model.reasoningEfforts)).toEqual([['low', 'max'], ['minimal', 'high'], undefined, undefined])
  })
})

describe('catalog-route model discovery', () => {
  it('includes the installed model input types for vision models', async () => {
    const ctx = await harness()
    const models = await ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai' })
    const installed = getBuiltinModels('openai').find(model => model.id === 'gpt-6-astra')
    expect(installed?.input).toContain('image')
    expect(models.find(model => model.id === 'gpt-6-astra')).toMatchObject({ inputModalities: installed?.input })
  })

  it('answers from the installed registry, with capacities and no network call', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'from-the-endpoint' }] }) })
    const ctx = await harness()

    const models = await ctx.llm.discoverModels('llm-pi-ai', { provider: 'deepseek', baseURL: server.url })

    // pi-ai's own registry is the authority for its own providers, and it
    // carries what a listing endpoint would not disclose.
    expect(models.map(model => model.id).sort())
      .toEqual(getBuiltinModels('deepseek').map(model => model.id).sort())
    expect(models.every(model => (model.contextWindow ?? 0) > 0 && (model.maxTokens ?? 0) > 0)).toBe(true)
    expect(server.paths).toEqual([])
  })

  it('needs no endpoint for a route the catalog describes', async () => {
    const ctx = await harness()
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'deepseek' })).resolves.not.toHaveLength(0)
  })

  it('queries an explicit OpenAI base and lists only the IDs returned by that endpoint', async () => {
    const storedId = getBuiltinModels('openai')[0]!.id
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'fixture-alias' }, { id: storedId }] }) })
    const baseURL = `${server.url}/proxy/v1`
    vi.stubEnv('PI_DISCOVERY_TEST_KEY', 'stored-key')
    const ctx = await harness({ providers: {
      openai: { baseURL, api: 'openai-responses', apiKeyEnv: 'PI_DISCOVERY_TEST_KEY', headers: { 'x-fixture': 'tenant' } },
    } })

    const models = [{ id: 'fixture-alias', name: 'fixture-alias' }, { id: storedId, name: storedId }]
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL })).resolves.toEqual(models)
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL, api: 'openai-completions' })).resolves.toEqual(models)
    expect(server.paths).toEqual(['/proxy/v1/models', '/proxy/v1/models'])
    expect(server.methods).toEqual(['GET', 'GET'])
    expect(server.headers.map(headers => [headers.authorization, headers['x-fixture']]))
      .toEqual([['Bearer stored-key', 'tenant'], [undefined, undefined]])
  })

  it('fills missing model metadata from an exact installed ID only at its listing destination and protocol', async () => {
    const [installed, other] = getBuiltinModels('openai').filter(model => model.api === 'openai-responses')
    if (installed === undefined || other === undefined) throw new Error('the OpenAI Responses catalog must contain two models')
    const body = { data: [{ id: installed.id, max_output_tokens: 16 }, { id: other.id }, { id: 'fixture-alias' }] }
    const fetchStub = vi.fn(async () => Response.json(body))
    vi.stubGlobal('fetch', fetchStub)
    const ctx = await harness()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL: installed.baseUrl })).resolves.toEqual([
      { id: installed.id, name: installed.name, contextWindow: installed.contextWindow, maxTokens: 16, inputModalities: installed.input },
      { id: other.id, name: other.name, contextWindow: other.contextWindow, inputModalities: other.input },
      { id: 'fixture-alias', name: 'fixture-alias' },
    ])
    await expect(ctx.llm.discoverModels('llm-pi-ai', {
      provider: 'openai', baseURL: installed.baseUrl, api: 'openai-completions',
    })).resolves.toContainEqual({ id: installed.id, name: installed.id, maxTokens: 16 })
    expect(fetchStub).toHaveBeenCalledTimes(2)
  })

  it('says where a route the catalog does not describe must get its models', async () => {
    const ctx = await harness()
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'acme-gateway' }))
      .rejects.toThrow(/ships no catalog for provider "acme-gateway".*set a baseURL/s)
    // A form that cleared the field says the same thing as one that never had it.
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'acme-gateway', baseURL: '' }))
      .rejects.toThrow(/set a baseURL/)
    // The seam refuses a request naming neither, so the module's own guard for
    // that shape is only reachable by calling it directly.
    await expect(discoverModels({})).rejects.toThrow(/set a baseURL/)
  })
})

describe('draft-provider model discovery', () => {
  it('reads an OpenAI-compatible listing and keeps the capacities it discloses', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        data: [
          { id: 'acme-large', display_name: 'Acme Large', context_length: 65_536, max_output_tokens: 4096 },
          { id: 'acme-camel', displayName: 'Acme Camel', contextWindow: 131_072, maxOutputTokens: 8192 },
          { id: 'acme-mixed', name: 'Acme Mixed', context_window: 32_768, maxTokens: 2048 },
          { id: 'acme-legacy', max_tokens: 1024 },
          { id: 'acme-small' },
        ],
      }),
    })
    const ctx = await harness()

    const models = await ctx.llm.discoverModels('llm-pi-ai', { baseURL: `${server.url}/v1`, apiKey: 'probe-key' })

    expect(models).toEqual([
      { id: 'acme-large', name: 'Acme Large', contextWindow: 65_536, maxTokens: 4096 },
      { id: 'acme-camel', name: 'Acme Camel', contextWindow: 131_072, maxTokens: 8192 },
      { id: 'acme-mixed', name: 'Acme Mixed', contextWindow: 32_768, maxTokens: 2048 },
      { id: 'acme-legacy', name: 'acme-legacy', maxTokens: 1024 },
      { id: 'acme-small', name: 'acme-small' },
    ])
    expect(server.paths).toEqual(['/v1/models'])
    expect(server.headers[0]?.authorization).toBe('Bearer probe-key')
    expect(server.headers[0]?.['user-agent']).toBe(userAgent())
  })

  it('reads an enriched models map using route ids and nested capacities', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        models: {
          'lobechat-deepseek-chat': {
            id: 'deepseek/deepseek-v4-flash',
            name: 'DeepSeek V4 Flash',
            limit: { context: 1_048_576, output: 384_000 },
          },
          'bare-route': {},
          '': { id: 'nested-id', display_name: 'Nested fallback' },
          'malformed-route': null,
          'primitive-route': 'not a model record',
        },
      }),
    })
    const ctx = await harness()

    expect(await ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url })).toEqual([
      {
        id: 'lobechat-deepseek-chat',
        name: 'DeepSeek V4 Flash',
        contextWindow: 1_048_576,
        maxTokens: 384_000,
      },
      { id: 'bare-route', name: 'bare-route' },
      { id: 'nested-id', name: 'Nested fallback' },
    ])
  })

  it('uses Anthropic model-listing paths, headers, and capacity fields', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        data: [
          {
            id: 'claude-sonnet',
            display_name: 'Claude Sonnet',
            max_input_tokens: 200_000,
            max_tokens: 64_000,
          },
        ],
      }),
    })
    const ctx = await harness()

    const rootModels = await ctx.llm.discoverModels('llm-pi-ai', {
      provider: 'anthropic',
      baseURL: server.url,
      apiKey: 'anthropic-key',
    })
    const versionedModels = await ctx.llm.discoverModels('llm-pi-ai', {
      baseURL: `${server.url}/v1`,
      api: 'anthropic-messages',
      apiKey: 'anthropic-key',
    })
    await ctx.llm.discoverModels('llm-pi-ai', {
      baseURL: server.url,
      api: 'anthropic-messages',
    })

    expect(rootModels).toEqual([
      { id: 'claude-sonnet', name: 'Claude Sonnet', contextWindow: 200_000, maxTokens: 64_000 },
    ])
    expect(versionedModels).toEqual(rootModels)
    expect(server.paths).toEqual([
      '/v1/models?limit=1000',
      '/v1/models?limit=1000',
      '/v1/models?limit=1000',
    ])
    expect(server.headers.map(headers => headers['x-api-key']))
      .toEqual(['anthropic-key', 'anthropic-key', undefined])
    expect(server.headers.map(headers => headers['anthropic-version']))
      .toEqual(['2023-06-01', '2023-06-01', '2023-06-01'])
    expect(server.headers.map(headers => headers.authorization)).toEqual([undefined, undefined, undefined])
    expect(server.headers.map(headers => headers['user-agent'])).toEqual([userAgent(), userAgent(), userAgent()])
  })

  it('follows Anthropic pages on the original endpoint and retries only the interrupted page', async () => {
    const server = await listingServer((response, count) => {
      if (count === 1) reply(response, {
        data: [{ id: 'fixture-vision', capabilities: { image_input: { supported: true } } }],
        has_more: true,
        last_id: 'cursor&ignored=1',
      })
      else if (count === 2) reply(response, { error: 'temporarily unavailable' }, 503)
      else reply(response, {
        data: [{ id: 'fixture-text', capabilities: { image_input: { supported: false } } }, { id: 'fixture-vision' }],
        has_more: false,
        last_id: null,
      })
    })
    const ctx = await harness(FAST_RETRY)

    await expect(ctx.llm.discoverModels('llm-pi-ai', {
      provider: 'anthropic', baseURL: `${server.url}/proxy/v1`, apiKey: 'fixture-key',
    })).resolves.toEqual([
      { id: 'fixture-vision', name: 'fixture-vision', inputModalities: ['text', 'image'] },
      { id: 'fixture-text', name: 'fixture-text', inputModalities: ['text'] },
    ])
    const nextPath = '/proxy/v1/models?limit=1000&after_id=cursor%26ignored%3D1'
    expect(server.paths).toEqual(['/proxy/v1/models?limit=1000', nextPath, nextPath])
    expect(server.headers.map(headers => headers['x-api-key'])).toEqual(Array(3).fill('fixture-key'))
  })

  it.each([
    { pagination: { has_more: true }, requests: 1, message: /invalid Anthropic model pagination/ },
    { pagination: { has_more: 'true' }, requests: 1, message: /invalid Anthropic model pagination/ },
    { pagination: { has_more: true, last_id: 'fixture-cursor' }, requests: 2, message: /repeated an Anthropic model pagination/ },
  ])('rejects invalid Anthropic pagination after $requests requests', async ({ pagination, requests, message }) => {
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'fixture-model' }], ...pagination }) })
    const ctx = await harness(FAST_RETRY)

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'anthropic', baseURL: server.url })).rejects.toThrow(message)
    expect(server.paths).toHaveLength(requests)
  })

  it('refuses partial Anthropic output after the page count or combined byte budget is exhausted', async () => {
    const pageFlood = await listingServer((response, count) => {
      reply(response, { data: [{ id: 'fixture-model' }], has_more: true, last_id: `cursor-${count}` })
    })
    const byteFlood = await listingServer((response, count) => {
      reply(response, { data: [{ id: 'fixture-model', pad: 'é'.repeat(1_200_000) }], has_more: true, last_id: `cursor-${count}` })
    })
    const ctx = await harness(FAST_RETRY)

    const discover = (baseURL: string) => ctx.llm.discoverModels('llm-pi-ai', { provider: 'anthropic', baseURL })
    await expect(discover(pageFlood.url)).rejects.toThrow(/more than 20 model listing pages/)
    await expect(discover(byteFlood.url)).rejects.toThrow(/more than 4194304 bytes/)
    expect(pageFlood.paths).toHaveLength(20)
    expect(byteFlood.paths).toHaveLength(2)
  })

  it('uses the Gemini model-listing path, header, and fields', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        models: [
          {
            name: 'models/gemini-pro',
            displayName: 'Gemini Pro',
            inputTokenLimit: 1_048_576,
            outputTokenLimit: 65_536,
            supportedGenerationMethods: ['generateContent', 'countTokens'],
          },
          { name: 'models/text-embedding', supportedGenerationMethods: ['embedContent'] },
          { name: 'gateway-alias' },
          { name: 'models/' },
          { displayName: 'nameless' },
        ],
        nextPageToken: 'ignored',
      }),
    })
    const ctx = await harness()

    const models = await ctx.llm.discoverModels('llm-pi-ai', {
      baseURL: `${server.url}/v1beta/`,
      api: 'google-generative-ai',
      apiKey: 'gemini-key',
    })

    expect(models).toEqual([
      { id: 'gemini-pro', name: 'Gemini Pro', contextWindow: 1_048_576, maxTokens: 65_536 },
      { id: 'gateway-alias', name: 'gateway-alias' },
    ])
    expect(server.paths).toEqual(['/v1beta/models?pageSize=1000'])
    expect(server.headers[0]?.['x-goog-api-key']).toBe('gemini-key')
    expect(server.headers[0]?.authorization).toBeUndefined()
  })

  it('leaves a Gemini probe with no key unauthenticated, and rejects a reply with no models array', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'm' }] }) })
    const ctx = await harness()

    const failure = ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url, api: 'google-generative-ai' })
    await expect(failure).rejects.toMatchObject({ code: 'DISCOVERY_FAILED' })
    await expect(failure).rejects.toThrow(/no "models" array/)
    expect(server.headers[0]?.['x-goog-api-key']).toBeUndefined()
  })

  it('prefers the standard data array when both supported formats are present', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        data: [{ id: 'standard' }],
        models: { enriched: { name: 'Enriched' } },
      }),
    })
    const ctx = await harness()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url }))
      .resolves.toEqual([{ id: 'standard', name: 'standard' }])
  })

  it('keeps a deployment path instead of resolving it away', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'm' }] }) })
    const ctx = await harness()

    await ctx.llm.discoverModels('llm-pi-ai', { baseURL: `${server.url}/openai/v1/` })

    expect(server.paths).toEqual(['/openai/v1/models'])
  })

  it('offers no credential when the draft names none', async () => {
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'm' }] }) })
    const ctx = await harness()

    await ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url })

    expect(server.headers[0]?.authorization).toBeUndefined()
  })

  it('authenticates configured routes the draft cannot supply a key for', async () => {
    // What the Models page actually sends after a key is saved: the form holds
    // the redacted descriptor, so the draft names the route and the endpoint
    // and no credential at all. Interrogating unauthenticated would answer 401
    // and read as a wrong key.
    const server = await listingServer({ body: JSON.stringify({ data: [{ id: 'm' }] }) })
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    vi.stubEnv('ACME_GATEWAY_KEY', 'stored-key')
    await ctx.plugin(LlmPiAi, {
      providers: {
        'acme-gateway': {
          apiKeyEnv: 'ACME_GATEWAY_KEY',
          api: 'openai-completions',
          baseURL: server.url,
          headers: { 'X-Company-Code': 'private-tenant' },
          models: [{ id: 'acme-large' }],
        },
        'plain-gateway': {
          apiKeyEnv: 'ACME_GATEWAY_KEY',
          api: 'openai-completions',
          baseURL: server.url,
          models: [{ id: 'plain-large' }],
        },
      },
    })

    await ctx.llm.discoverModels('llm-pi-ai', { provider: 'acme-gateway', baseURL: server.url })
    // A key typed into the form is the one being tested — possibly the
    // replacement for the stored one — so it wins without resolving the
    // missing stored credential, while the route's headers still apply.
    vi.stubEnv('ACME_GATEWAY_KEY', undefined)
    await ctx.llm.discoverModels('llm-pi-ai', { provider: 'acme-gateway', baseURL: server.url, apiKey: 'typed' })
    // A route no profile declares yet is the create case: nothing is stored.
    await ctx.llm.discoverModels('llm-pi-ai', { provider: 'not-declared-yet', baseURL: server.url })
    // A configured route without deployment headers still contributes its
    // stored credential without inventing a header map.
    await ctx.llm.discoverModels('llm-pi-ai', { provider: 'plain-gateway', baseURL: server.url, apiKey: 'plain-typed' })

    expect(server.headers.map(headers => headers.authorization))
      .toEqual(['Bearer stored-key', 'Bearer typed', undefined, 'Bearer plain-typed'])
    expect(server.headers.map(headers => headers['x-company-code']))
      .toEqual(['private-tenant', 'private-tenant', undefined, undefined])
  })

  it('leaves a catalog route\'s credential unresolved, having never reached the network', async () => {
    // The catalog answers before any endpoint is asked, so a route whose
    // profile names a credential that is not set must still answer rather than
    // failing over a key the interrogation never needed.
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    vi.stubEnv('ABSENT_FOR_DISCOVERY', undefined)
    await ctx.plugin(LlmPiAi, { providers: { deepseek: { apiKeyEnv: 'ABSENT_FOR_DISCOVERY' } } })

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'deepseek' })).resolves.not.toHaveLength(0)
  })

  it('binds stored credentials and headers to the actual scheme, host, port, path, and protocol', async () => {
    const requests: { href: string; authorization: string | null; tenant: string | null }[] = []
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      const headers = new Headers(init.headers)
      requests.push({ href: url.href, authorization: headers.get('authorization'), tenant: headers.get('x-fixture-tenant') })
      return Response.json({ data: [] })
    })
    vi.stubEnv('PI_DISCOVERY_TEST_KEY', 'stored-key')
    const baseURL = 'https://gateway.example:8443/proxy/v1'
    const ctx = await harness({ providers: {
      openai: { baseURL, apiKeyEnv: 'PI_DISCOVERY_TEST_KEY', headers: { 'x-fixture-tenant': 'fixture-tenant' } },
    } })
    const request = (url: string, options: { api?: string; apiKey?: string } = {}) =>
      ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL: url, ...options })

    await request(`${baseURL}/`)
    vi.stubEnv('PI_DISCOVERY_TEST_KEY', undefined)
    await request('http://gateway.example:8443/proxy/v1')
    await request('https://other.example:8443/proxy/v1')
    await request('https://gateway.example:8080/proxy/v1')
    await request('https://gateway.example:8443/other/v1')
    await request(baseURL, { api: 'openai-completions' })
    await request('https://other.example:8443/proxy/v1', { apiKey: 'entered-key' })

    expect(requests).toEqual([
      { href: `${baseURL}/models`, authorization: 'Bearer stored-key', tenant: 'fixture-tenant' },
      { href: 'http://gateway.example:8443/proxy/v1/models', authorization: null, tenant: null },
      { href: 'https://other.example:8443/proxy/v1/models', authorization: null, tenant: null },
      { href: 'https://gateway.example:8080/proxy/v1/models', authorization: null, tenant: null },
      { href: 'https://gateway.example:8443/other/v1/models', authorization: null, tenant: null },
      { href: `${baseURL}/models`, authorization: null, tenant: null },
      { href: 'https://other.example:8443/proxy/v1/models', authorization: 'Bearer entered-key', tenant: null },
    ])
  })

  it.each([
    'https://user:fixture-secret@gateway.example/v1', 'https://user@gateway.example/v1',
    'https://gateway.example/v1?key=fixture-secret', 'https://gateway.example/v1?',
    'https://gateway.example/v1#fixture-secret', 'https://gateway.example/v1#',
    'ftp://gateway.example/v1', '/v1',
  ])('rejects the invalid discovery URL %s before loading credentials or issuing a GET', async (baseURL) => {
    const fetchStub = vi.fn()
    vi.stubGlobal('fetch', fetchStub)
    const stored = vi.fn()

    const outcome = discoverModels({ provider: 'openai', baseURL }, stored)
    await expect(outcome).rejects.toMatchObject({ code: 'DISCOVERY_FAILED' })
    await expect(outcome).rejects.toThrow(
      /^model discovery requires an absolute HTTP\(S\) baseURL without credentials, a query, or a fragment$/,
    )
    expect(stored).not.toHaveBeenCalled()
    expect(fetchStub).not.toHaveBeenCalled()
  })

  it.each([307, 302])('does not follow or retry HTTP %s, even with headers not stripped by Fetch', async (status) => {
    const redirected = await listingServer({ body: JSON.stringify({ data: [{ id: 'must-not-be-seen' }] }) })
    const server = await listingServer((response) => {
      response.writeHead(status, { location: `${redirected.url}/different` })
      response.end('redirect')
    })
    vi.stubEnv('PI_DISCOVERY_TEST_KEY', 'stored-key')
    const ctx = await harness({ ...FAST_RETRY, providers: { anthropic: {
      baseURL: `${server.url}/v1`, apiKeyEnv: 'PI_DISCOVERY_TEST_KEY', headers: { 'x-fixture-tenant': 'fixture-tenant' },
    } } })

    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url, provider: 'anthropic' }))
      .rejects.toThrow(/redirects are not followed/)
    expect(server.paths).toEqual(['/v1/models?limit=1000'])
    expect(server.headers[0]?.['x-api-key']).toBe('stored-key')
    expect(server.headers[0]?.['x-fixture-tenant']).toBe('fixture-tenant')
    expect(redirected.paths).toEqual([])
  })

  it('drops unusable rows rather than failing the whole listing', async () => {
    const server = await listingServer({
      body: JSON.stringify({
        data: [
          { id: 'good' },
          { id: '' },
          { name: 'no id at all' },
          null,
          { id: 'good' },
          { id: 'zero-capacity', context_length: 0, max_tokens: -1 },
        ],
      }),
    })
    const ctx = await harness()

    expect(await ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url }))
      .toEqual([{ id: 'good', name: 'good' }, { id: 'zero-capacity', name: 'zero-capacity' }])
  })

  it('points at the credential for a rejected one, and only then', async () => {
    const ctx = await harness(FAST_RETRY)

    for (const status of [401, 403]) {
      const refused = await listingServer({ status, body: '{"error":"nope"}' })
      await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: refused.url, apiKey: 'wrong' }))
        .rejects.toThrow(new RegExp(`answered ${status}; check the API key`))
      expect(refused.paths).toEqual(['/models'])
    }

    // A server fault is not a credential problem, so it must not send the user
    // off to re-check a key that is fine.
    const broken = await listingServer({ status: 500, body: '{"error":"boom"}' })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: broken.url, apiKey: 'fine' }))
      .rejects.toThrow(/answered 500$/)
    expect(broken.paths).toEqual(Array(6).fill('/models'))
  })

  it.each([404, 501])('stops on a permanent HTTP %s without returning the installed catalog', async (status) => {
    const ctx = await harness(FAST_RETRY)
    const refused = await listingServer({ status })

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL: refused.url }))
      .rejects.toThrow(new RegExp(`answered ${status}$`))
    expect(refused.paths).toEqual(['/models'])
  })

  it('keeps the permanent HTTP error even when discarding its body fails', async () => {
    const fetchStub = vi.fn(async () => new Response(new ReadableStream({
      start(controller) { controller.error(new Error('fixture body failure')) },
    }), { status: 404 }))
    vi.stubGlobal('fetch', fetchStub)
    const ctx = await harness(FAST_RETRY)

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL: 'https://gateway.example' }))
      .rejects.toThrow(/answered 404$/)
    expect(fetchStub).toHaveBeenCalledTimes(1)
  })

  it('retries a network failure, interrupted body, 408, 429 and 503 on the same GET before a success', async () => {
    const server = await listingServer((response, count) => {
      if (count === 1) { response.destroy(); return }
      if (count === 2) {
        response.writeHead(200, { 'connection': 'close', 'content-length': '256' })
        response.end('{"data":[')
        return
      }
      const status = [408, 429, 503][count - 3]
      if (status !== undefined) reply(response, { error: 'retry fixture' }, status)
      else reply(response, { data: [{ id: 'fixture-model' }] })
    })
    const ctx = await harness(FAST_RETRY)

    await expect(ctx.llm.discoverModels('llm-pi-ai', {
      provider: 'openai', baseURL: `${server.url}/v1`, apiKey: 'fixture-key',
    })).resolves.toEqual([{ id: 'fixture-model', name: 'fixture-model' }])
    expect(server.paths).toEqual(Array(6).fill('/v1/models'))
    expect(server.methods).toEqual(Array(6).fill('GET'))
    expect(server.headers.map(headers => headers.authorization)).toEqual(Array(6).fill('Bearer fixture-key'))
    expect(delay).toHaveBeenCalledTimes(5)
  })

  it('obeys the discovery retry override instead of an unbounded inference retry policy', async () => {
    const server = await listingServer({ status: 503 })
    const ctx = await harness({ providers: {
      openai: { baseURL: server.url, retryPolicy: { mode: 'always' } },
    }, modelDiscovery: { maxRetries: 0 } })

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai', baseURL: server.url }))
      .rejects.toThrow(/answered 503$/)
    expect(server.paths).toEqual(['/models'])
  })

  it('times out during a body read and retries without waiting for stream cancellation to settle', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const reading = Promise.withResolvers<undefined>()
    const releaseCancellation = Promise.withResolvers<undefined>()
    const cancelBody = vi.fn(() => releaseCancellation.promise)
    const fetchStub = vi.fn(async () => Response.json({ data: [{ id: 'fixture-model' }] }))
    fetchStub.mockImplementationOnce(async () => new Response(new ReadableStream<Uint8Array>({
      pull() { reading.resolve(undefined) },
      cancel: cancelBody,
    })))
    vi.stubGlobal('fetch', fetchStub)
    const ctx = await harness({ modelDiscovery: { ...FAST_RETRY.modelDiscovery, timeoutMs: 30 } })

    const outcome = ctx.llm.discoverModels('llm-pi-ai', { baseURL: 'https://gateway.example' })
    try {
      await reading.promise
      await vi.advanceTimersByTimeAsync(30)
      await expect(outcome).resolves.toEqual([{ id: 'fixture-model', name: 'fixture-model' }])
      expect(cancelBody).toHaveBeenCalledTimes(1)
      expect(fetchStub).toHaveBeenCalledTimes(2)
    } finally {
      releaseCancellation.resolve(undefined)
    }
  })

  it('applies the cumulative deadline to a paginated refresh without publishing a partial result', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const secondPage = Promise.withResolvers<undefined>()
    const paths: string[] = []
    vi.stubGlobal('fetch', async (url: URL, { signal }: RequestInit) => {
      paths.push(`${url.pathname}${url.search}`)
      if (paths.length === 1) return Response.json({ data: [{ id: 'fixture-model' }], has_more: true, last_id: 'fixture-id' })
      secondPage.resolve(undefined)
      return await new Promise<Response>((_, reject) => {
        signal?.addEventListener('abort', () => { reject(new Error('fixture received abort', { cause: signal.reason })) }, { once: true })
      })
    })
    const ctx = await harness({ modelDiscovery: { totalTimeoutMs: 40 } })
    const outcome = ctx.llm.discoverModels('llm-pi-ai', { baseURL: 'https://gateway.example', provider: 'anthropic' })
    const timedOut = expect(outcome).rejects.toThrow(/the model listing did not finish within 40 ms/)

    await secondPage.promise
    await vi.advanceTimersByTimeAsync(40)
    await timedOut
    expect(paths).toEqual(['/v1/models?limit=1000', '/v1/models?limit=1000&after_id=fixture-id'])
  })

  it('cancels a scheduled retry without sending another GET', async () => {
    const server = await listingServer({ status: 429 })
    const controller = new AbortController()
    const ctx = await harness({ modelDiscovery: { initialDelayMs: 60_000, maxDelayMs: 60_000 } })
    const outcome = ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url }, controller.signal)
    const aborted = expect(outcome).rejects.toMatchObject({ code: 'ABORTED' })

    try {
      await vi.waitFor(() => { expect(delay).toHaveBeenCalledTimes(1) })
    } finally {
      controller.abort('fixture cancellation')
    }
    await aborted
    expect(server.paths).toEqual(['/models'])
  })

  it('reports a reply that is not a model listing', async () => {
    const server = await listingServer({ body: '{"models":[]}' })
    const ctx = await harness()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url }))
      .rejects.toThrow(/neither a "data" array nor a "models" object/)
    expect(server.paths).toEqual(['/models'])

    const broken = await listingServer({ body: 'not json at all' })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: broken.url }))
      .rejects.toThrow(/did not answer with JSON/)
    expect(broken.paths).toEqual(['/models'])
    const empty = await listingServer({ status: 204 })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: empty.url }))
      .rejects.toThrow(/did not answer with JSON/)
  })

  it('refuses an oversized reply, whether its length is declared or streamed', async () => {
    const ctx = await harness()
    // Just over the four-megabyte ceiling, as one padded model row.
    const oversized = `{"data":[{"id":"m","pad":"${'x'.repeat(4 * 1024 * 1024)}"}]}`

    const declared = await listingServer({ body: oversized })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: declared.url }))
      .rejects.toThrow(/answered with more than 4194304 bytes/)
    expect(declared.paths).toEqual(['/models'])

    // A streamed reply declares no length, so the ceiling has to hold on the
    // body the harness actually read.
    const streamed = await listingServer({ chunks: ['{"data":[{"id":"m","pad":"', 'x'.repeat(4 * 1024 * 1024), '"}]}'] })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: streamed.url }))
      .rejects.toThrow(/answered with more than 4194304 bytes/)
    expect(streamed.paths).toEqual(['/models'])
  })

  it.each(['azure-openai-responses', 'openai-codex-responses'])(
    'says it cannot interrogate %s rather than guessing a shape',
    async (api) => {
      // Azure authenticates with an `api-key` header and an `api-version`
      // query despite its OpenAI lineage, and Codex uses OAuth; guessing at
      // either would report an auth failure as a provider with no models.
      const ctx = await harness()
      await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: 'https://gateway.example/v1', api }))
        .rejects.toMatchObject({ code: 'DISCOVERY_UNSUPPORTED' })
    },
  )

  it('reports cancellation during the body read as an abort, not a raw reason', async () => {
    const ctx = await harness()
    const controller = new AbortController()
    const bodyRead = Promise.withResolvers<undefined>()
    vi.stubGlobal('fetch', async (_url: string | URL, init?: RequestInit) => {
      const signal = init?.signal
      if (signal === undefined || signal === null) throw new Error('expected a discovery signal')
      return new Response(new ReadableStream<Uint8Array>({
        pull(stream) {
          bodyRead.resolve(undefined)
          return new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => {
              stream.error(signal.reason)
              resolve()
            }, { once: true })
          })
        },
      }))
    })
    const probe = ctx.llm.discoverModels('llm-pi-ai', {
      baseURL: 'https://slow.example/v1',
    }, controller.signal)
    await bodyRead.promise
    controller.abort('test cancellation')

    await expect(probe).rejects.toMatchObject({ code: 'ABORTED' })
  })

  it('honors caller cancellation', async () => {
    const ctx = await harness()
    const aborted = AbortSignal.abort('test cancellation')
    const server = await listingServer({ body: '{"data":[]}' })
    await expect(ctx.llm.discoverModels('llm-pi-ai', {
      baseURL: server.url,
    }, aborted)).rejects.toMatchObject({ code: 'ABORTED' })
    expect(server.paths).toEqual([])
  })

  it('is offered for the namespace, and refuses one it does not serve', async () => {
    const ctx = await harness()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai' })).resolves.not.toHaveLength(0)
    await expect(ctx.llm.discoverModels('llm-deepseek', { baseURL: 'https://api.deepseek.com' }))
      .rejects.toMatchObject({ code: 'NO_DISCOVERY' })
    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: '' }))
      .rejects.toMatchObject({ code: 'INVALID_DISCOVERY' })
  })

  it('withdraws the offer when the plugin unloads', async () => {
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    const fiber = await ctx.plugin(LlmPiAi, {})
    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai' })).resolves.not.toHaveLength(0)

    await fiber.dispose()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { provider: 'openai' }))
      .rejects.toMatchObject({ code: 'NO_DISCOVERY' })
  })
})

describe('probe key format', () => {
  it('reports an illegal probe key as a credential fault, not an unreachable endpoint', async () => {
    await expect(discoverModels({
      baseURL: 'https://acme.test',
      api: 'openai-completions',
      apiKey: 'sk-\u{1F600}',
    })).rejects.toMatchObject({ code: 'INVALID_CREDENTIAL' })
  })

  it('reports a blank probe key as a credential fault too', async () => {
    // The Models page omits `apiKey` entirely for a cleared field rather than
    // sending '', so this pins the contract for every other caller: a supplied
    // key is judged, and only an absent one probes unauthenticated. '' means
    // "I have a key" and is answered as the empty key it is.
    await expect(discoverModels({
      baseURL: 'https://acme.test',
      api: 'openai-completions',
      apiKey: '',
    })).rejects.toMatchObject({ code: 'INVALID_CREDENTIAL' })
  })

  it('leaves a probe with no key unauthenticated', async () => {
    // The file's other cases capture headers through a real local HTTP server
    // (`listingServer`); this one has no route or stored key to resolve, so
    // the smallest real double is a `fetch` stub, scoped to this test and
    // unstubbed by the shared `afterEach` above.
    const requests: RequestInit[] = []
    vi.stubGlobal('fetch', async (_url: string | URL, init?: RequestInit) => {
      requests.push(init ?? {})
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    await discoverModels({ baseURL: 'https://acme.test', api: 'openai-completions' })

    const headers = new Headers(requests[0]?.headers)
    expect(headers.has('authorization')).toBe(false)
  })
})

/**
 * Replies recorded from live endpoints on 2026-09-02, plus the reply
 * Anthropic's List Models reference documents. Each file keeps the reply's
 * top-level fields and entry objects verbatim; only a recorded entry list is
 * cut down to the named entries so the archive stays small.
 */
const RECORDED_LISTINGS = [
  {
    name: 'OpenRouter GET /api/v1/models',
    file: 'openrouter-2026-09-02.json',
    api: 'openai-completions',
    models: [
      { id: 'anthropic/claude-fable-5.1', name: 'Anthropic: Claude Fable 5.1', contextWindow: 1_000_000, maxTokens: 128_000 },
      // The router's own aggregate route reports no completion cap.
      { id: 'openrouter/auto-beta', name: 'Auto Router (Beta)', contextWindow: 2_000_000 },
      { id: 'deepseek/deepseek-v4-flash', name: 'DeepSeek: DeepSeek V4 Flash 0423', contextWindow: 1_048_576, maxTokens: 384_000 },
    ],
  },
  {
    name: 'the models.dev anthropic provider object',
    file: 'models-dev-anthropic-2026-09-02.json',
    api: 'openai-completions',
    models: [
      { id: 'claude-opus-4-7', name: 'Claude Opus 4.7', contextWindow: 1_000_000, maxTokens: 128_000 },
      { id: 'claude-fable-5-1', name: 'Claude Fable 5.1', contextWindow: 1_000_000, maxTokens: 128_000 },
      { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5 (latest)', contextWindow: 200_000, maxTokens: 64_000 },
    ],
  },
  {
    name: 'DeepSeek GET /models',
    file: 'deepseek-2026-09-02.json',
    api: 'openai-completions',
    models: [
      { id: 'deepseek-v4-flash', name: 'deepseek-v4-flash' },
      { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' },
      { id: 'deepseek-v4-flash-vision-exp', name: 'deepseek-v4-flash-vision-exp' },
    ],
  },
  {
    name: "Anthropic's documented GET /v1/models example",
    file: 'anthropic-reference-example.json',
    api: 'anthropic-messages',
    // The reference example fills both capacities with 0, which is not a
    // usable capacity, so the row carries the name alone.
    models: [{ id: 'claude-opus-5', name: 'Claude Opus 5', inputModalities: ['text', 'image'] }],
  },
]

describe('recorded provider listings', () => {
  it.each(RECORDED_LISTINGS)('reads $name as recorded', async ({ file, api, models }) => {
    const body = await readFile(new URL(`./fixtures/model-listings/${file}`, import.meta.url), 'utf8')
    const server = await listingServer((response, count) => {
      if (count === 1) { response.end(body); return }
      reply(response, { data: [], has_more: false })
    })
    const ctx = await harness()

    await expect(ctx.llm.discoverModels('llm-pi-ai', { baseURL: server.url, api })).resolves.toEqual(models)
  })
})

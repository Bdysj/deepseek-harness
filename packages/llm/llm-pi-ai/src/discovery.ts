/**
 * Lists candidate models for provider settings without persisting their selection.
 * Built-in routes use the installed catalog except OpenAI and Anthropic with an
 * explicit endpoint. Live lists are advertisements, not checks of chat support.
 *
 * @module dsh-llm-pi-ai/discovery
 */

import { addAbortListener } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { normalizeApiKey } from '@deepseek-ai/dsh-credentials'
import { INVALID_CREDENTIAL_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import type { LlmDiscoveredModel, LlmModelDiscoveryOperation } from '@deepseek-ai/dsh-llm'
import { attributionHeaders } from '@deepseek-ai/dsh-llm'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import type { Api, Model } from '@earendil-works/pi-ai'
import { catalogModels, inferredCatalogEntry, THINKING_LEVELS } from './catalog.ts'
import { DEFAULT_MODEL_DISCOVERY_POLICY } from './config.ts'
import type { ModelDiscoveryPolicy } from './config.ts'

/**
 * Protocols whose model listing this module can read. OpenAI protocols use
 * bearer auth at `GET {baseURL}/models`; Anthropic Messages uses `x-api-key`
 * and `anthropic-version` at its native `GET /v1/models`; Gemini uses
 * `x-goog-api-key` at `GET {baseURL}/models`. Azure is absent
 * despite its OpenAI lineage — it authenticates with an `api-key` header and
 * requires an `api-version` query — and Codex authenticates through OAuth;
 * guessing at either would report an authentication failure as a provider
 * with no models. pi-ai's remaining protocols are absent for the same reason.
 * The route protocol table in `provider.ts` may name a protocol absent here;
 * discovery reports it as unsupported.
 */
const LISTABLE_PROTOCOLS: ReadonlySet<string> = new Set([
  'anthropic-messages',
  'google-generative-ai',
  'openai-completions',
  'openai-responses',
])

/** Stable API version required by Anthropic's model-listing endpoint. */
const ANTHROPIC_VERSION = '2023-06-01'

/** Largest model-list page accepted by Anthropic's public endpoint. */
const ANTHROPIC_MODEL_LIMIT = 1000
const MAX_LISTING_PAGES = 20
const MAX_CURSOR_LENGTH = 1024

/** Largest model-list page accepted by the Gemini API; discovery reads one page and does not follow `nextPageToken`. */
const GEMINI_MODEL_LIMIT = 1000

/**
 * Maximum cumulative reply bytes, enforced on the decoded HTTP body stream
 * regardless of the server's declared length.
 */
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024

/** Capacity fields nested by enriched model-directory replies. */
interface ListingLimit {
  context?: unknown
  output?: unknown
}

/** Per-route capacities OpenRouter nests under each entry. */
interface ListingTopProvider {
  max_completion_tokens?: unknown
}

/** One entry of a supported `GET /models` reply. */
interface ListingEntry {
  id?: unknown
  /** Common gateway extensions; absent from the official listings. */
  name?: unknown
  display_name?: unknown
  displayName?: unknown
  contextWindow?: unknown
  context_window?: unknown
  context_length?: unknown
  max_input_tokens?: unknown
  maxOutputTokens?: unknown
  max_tokens?: unknown
  max_output_tokens?: unknown
  maxTokens?: unknown
  limit?: ListingLimit | null
  top_provider?: ListingTopProvider | null
  capabilities?: {
    image_input?: { supported?: unknown } | null
    /** Anthropic's effort support: one `{ supported }` object per level. */
    effort?: Record<string, unknown> | null
  } | null
  /** Codex-style levels, as `{ effort }` objects or plain names. */
  supported_reasoning_levels?: unknown
}

/** A positive integer field of a listing entry, or `undefined` when absent or unusable. */
function capacity(...candidates: readonly unknown[]): number | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0) return candidate
  }
  return undefined
}

/** A non-empty string field of a listing entry, or `undefined`. */
function label(...candidates: readonly unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate
  }
  return undefined
}

/**
 * The reasoning levels a listing entry discloses, least to greatest. Names
 * pi-ai has no level for, such as `ultra`, are dropped, and so is `none`: a
 * gateway can list it for a model whose upstream cannot turn reasoning off.
 */
function disclosedEfforts(entry: ListingEntry | null): readonly string[] | undefined {
  const names = new Set<unknown>()
  for (const [level, support] of Object.entries(entry?.capabilities?.effort ?? {})) {
    if ((support as { supported?: unknown } | null)?.supported === true) names.add(level)
  }
  const listed = entry?.supported_reasoning_levels
  if (names.size === 0 && Array.isArray(listed)) {
    for (const level of listed as readonly unknown[]) {
      names.add(typeof level === 'string' ? level : (level as { effort?: unknown } | null)?.effort)
    }
  }
  const levels = THINKING_LEVELS.filter(level => level !== 'off' && names.has(level))
  return levels.length === 0 ? undefined : levels
}

/**
 * Resolve a plain HTTP(S) base to the exact request URL, retaining gateway
 * path prefixes. Anthropic accepts bases with or without a trailing `/v1`.
 */
function listingUrl(baseURL: string, api: string): URL | undefined {
  const url = URL.parse(baseURL)
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username || url.password || url.href.includes('?') || url.href.includes('#')) return undefined
  const path = url.pathname.replace(/\/+$/, '')
  if (api === 'anthropic-messages') {
    url.pathname = `${path.replace(/\/v1$/, '')}/v1/models`
    url.searchParams.set('limit', String(ANTHROPIC_MODEL_LIMIT))
  } else {
    url.pathname = `${path}/models`
    if (api === 'google-generative-ai') url.searchParams.set('pageSize', String(GEMINI_MODEL_LIMIT))
  }
  return url
}

/**
 * Read a reply body, refusing one that outgrows the ceiling. A declared length
 * is checked first so an honest server is turned away without transferring
 * anything; the accumulated total is what actually enforces the bound, because
 * a server that under-declares (or streams) tells us nothing up front.
 */
async function readBounded(response: Response, remainingBytes: number, signal: AbortSignal): Promise<{ text: string; bytes: number }> {
  const oversized = (): LlmError =>
    new LlmError(`the endpoint answered with more than ${MAX_RESPONSE_BYTES} bytes of model listing data`, 'DISCOVERY_FAILED')
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > remainingBytes) {
    discardBody(response)
    throw oversized()
  }
  if (response.body === null) return { text: '', bytes: 0 }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    await withSignal(signal, async () => {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > remainingBytes) throw oversized()
        chunks.push(value)
      }
    })
  } finally {
    // A tee branch can wait for its peer to close. Cancel this read without extending its deadline.
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { text: new TextDecoder().decode(body), bytes: total }
}

/** Discard an unused body without replacing the HTTP status or size failure with a stream error. */
function discardBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined)
}

/**
 * Read one supported model-listing reply. The standard `data` array takes
 * precedence when both supported formats are present. An enriched `models`
 * map uses each property key as the endpoint-facing id; its nested `id` is
 * only a fallback for an empty key because gateways may put a canonical model
 * identity there instead of the alias they accept on requests. Only
 * object-valued map entries are models; primitive properties are ignored
 * because they may be directory metadata rather than model records.
 *
 * Entries without a usable id are skipped rather than failing the whole
 * interrogation: a single malformed row should not deny the user the rest of
 * a working endpoint's catalog. Missing names fall back to the adopted id so
 * the Web form receives a complete human-readable row.
 */
function readListing(
  body: unknown,
  api: string,
  catalogEntry: (id: string) => LlmDiscoveredModel | undefined,
): LlmDiscoveredModel[] {
  const listing = body as { data?: unknown; models?: unknown } | null
  const data = listing?.data
  let listed: { readonly key?: string; readonly raw: unknown }[]
  if (Array.isArray(data)) {
    const rows = data as readonly unknown[]
    listed = rows.map(raw => ({ raw }))
  } else {
    const models = listing?.models
    if (models === null || typeof models !== 'object' || Array.isArray(models)) {
      throw new LlmError(
        'the endpoint\'s model listing has neither a "data" array nor a "models" object; '
        + 'enter this provider\'s models by hand',
        'DISCOVERY_FAILED',
      )
    }
    listed = Object.entries(models as Record<string, unknown>)
      .filter(([, raw]) => raw !== null && typeof raw === 'object' && !Array.isArray(raw))
      .map(([key, raw]) => ({ key, raw }))
  }
  const models: LlmDiscoveredModel[] = []
  for (const { key, raw } of listed) {
    const entry = raw as ListingEntry | null
    const id = label(key, entry?.id)
    if (id === undefined) continue
    const installed = catalogEntry(id)
    const name = label(entry?.name, entry?.display_name, entry?.displayName) ?? installed?.name ?? id
    const contextWindow = capacity(
      entry?.contextWindow,
      entry?.context_window,
      entry?.context_length,
      entry?.max_input_tokens,
      entry?.limit?.context,
    ) ?? installed?.contextWindow
    const maxTokens = capacity(
      entry?.maxOutputTokens,
      entry?.max_output_tokens,
      entry?.maxTokens,
      entry?.max_tokens,
      entry?.limit?.output,
      entry?.top_provider?.max_completion_tokens,
    )
    let inputModalities = installed?.inputModalities
    if (api === 'anthropic-messages') {
      const image = entry?.capabilities?.image_input?.supported
      if (image === true) inputModalities = ['text', 'image']
      if (image === false) inputModalities = ['text']
    }
    const efforts = disclosedEfforts(entry)
    // A model the catalog describes keeps its catalog levels, which also state
    // whether reasoning can be turned off; a listing cannot say that.
    const reasoningEfforts = efforts !== undefined && inferredCatalogEntry(id, api)?.reasoning !== true ? efforts : undefined
    models.push({
      id,
      name,
      ...contextWindow === undefined ? {} : { contextWindow },
      ...maxTokens === undefined ? {} : { maxTokens },
      ...inputModalities === undefined ? {} : { inputModalities },
      ...reasoningEfforts === undefined ? {} : { reasoningEfforts },
    })
  }
  return models
}

/** One entry of a Gemini `GET /models` reply. */
interface GeminiListingEntry {
  name?: unknown
  displayName?: unknown
  inputTokenLimit?: unknown
  outputTokenLimit?: unknown
  supportedGenerationMethods?: unknown
}

/**
 * Read a Gemini model-listing reply. Each entry's `name` is a resource name
 * such as `models/gemini-2.5-pro`; the request id is that name without the
 * `models/` prefix, because pi-ai's Gemini protocol sends the bare id. Entries
 * that declare generation methods without `generateContent`, such as embedding
 * models, cannot serve a conversation and are skipped.
 */
function readGeminiListing(body: unknown): LlmDiscoveredModel[] {
  const listed = (body as { models?: unknown } | null)?.models
  if (!Array.isArray(listed)) {
    throw new LlmError(
      'the endpoint\'s model listing has no "models" array; enter this provider\'s models by hand',
      'DISCOVERY_FAILED',
    )
  }
  const models: LlmDiscoveredModel[] = []
  for (const raw of listed as readonly unknown[]) {
    const entry = raw as GeminiListingEntry | null
    const methods = entry?.supportedGenerationMethods
    if (Array.isArray(methods) && !methods.includes('generateContent')) continue
    const id = label(entry?.name)?.replace(/^models\//, '')
    if (id === undefined || id.length === 0) continue
    const contextWindow = capacity(entry?.inputTokenLimit)
    const maxTokens = capacity(entry?.outputTokenLimit)
    models.push({
      id,
      name: label(entry?.displayName) ?? id,
      ...contextWindow === undefined ? {} : { contextWindow },
      ...maxTokens === undefined ? {} : { maxTokens },
    })
  }
  return models
}

/**
 * Reject invalid probe keys before building HTTP headers.
 * @param raw - the key typed into the form or read from storage.
 * @returns the trimmed, usable key.
 */
function usableProbeKey(raw: string): string {
  const checked = normalizeApiKey(raw)
  if (checked.ok) return checked.value
  throw new LlmError(
    checked.reason === 'empty'
      ? 'this provider\'s API key is blank; enter it on the Models page, or clear it to probe unauthenticated'
      : 'this provider\'s API key contains characters no HTTP header can carry; paste the raw key only',
    INVALID_CREDENTIAL_CODE,
  )
}

/** Host-owned profile inputs that a configuration draft deliberately omits. */
export interface StoredModelDiscoveryProfile {
  /** Configured or installed base URL, absent when there is no fixed destination. */
  readonly baseURL: string | undefined
  /** Configured wire protocol, absent to use the provider's listing default. */
  readonly api: string | undefined
  /** Deployment headers configured on the named route. */
  readonly headers: Readonly<Record<string, string>> | undefined
  /** Resolve a credential after destination matching, if the draft carries no replacement key. */
  readonly resolveApiKey: () => Promise<string | undefined>
}

function listingApi(provider: string | undefined, api: string | undefined): string {
  if (api !== undefined) return api
  if (provider === 'openai') return 'openai-responses'
  if (provider === 'anthropic') return 'anthropic-messages'
  return 'openai-completions'
}

function boundProfile(
  profile: StoredModelDiscoveryProfile | undefined,
  provider: string | undefined,
  api: string,
  url: URL,
): StoredModelDiscoveryProfile | undefined {
  if (profile?.baseURL === undefined || listingApi(provider, profile.api) !== api) return undefined
  if (listingUrl(profile.baseURL, api)?.href !== url.href) return undefined
  return profile
}

function discoveredCatalogModel(model: Model<Api>): LlmDiscoveredModel {
  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    inputModalities: [...model.input],
  }
}

function aborted(cause: unknown): LlmError {
  return new LlmError('model discovery aborted by caller', 'ABORTED', { cause })
}

// Fetch receives the same signal, but an interrupted body read can stay pending in undici.
async function withSignal<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  signal.throwIfAborted()
  const interrupted = Promise.withResolvers<never>()
  using _listener = addAbortListener(signal, () => { interrupted.reject(signal.reason) })
  return await Promise.race([operation(), interrupted.promise])
}

const DISCOVERY_TIMEOUT = 'MODEL_DISCOVERY_GET_TIMEOUT'
const TOTAL_DISCOVERY_TIMEOUT = 'MODEL_DISCOVERY_TOTAL_TIMEOUT'

function retryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503
    || status === 504 || status === 529
}

/** Read one page; each retry uses the same GET, including the bound headers and cursor. */
async function fetchListingPage(
  url: URL,
  headers: Headers,
  remainingBytes: number,
  policy: ModelDiscoveryPolicy,
  signal: AbortSignal,
): Promise<{ text: string; bytes: number }> {
  const subject = `${url.origin}${url.pathname}`
  for (let attempt = 0; ; attempt++) {
    let failure: LlmError
    {
      using timer = deadline(signal, policy.timeoutMs, DISCOVERY_TIMEOUT)
      try {
        const response = await withSignal(timer.signal, () =>
          fetch(url, { method: 'GET', headers, signal: timer.signal, redirect: 'manual' }))
        if (response.ok) return await readBounded(response, remainingBytes, timer.signal)
        discardBody(response)
        let guidance = ''
        if (response.status === 401 || response.status === 403) guidance = '; check the API key'
        if (response.status >= 300 && response.status < 400) guidance = '; redirects are not followed; set the final baseURL'
        failure = new LlmError(`${subject} answered ${response.status}${guidance}`, 'DISCOVERY_FAILED')
        if (!retryableStatus(response.status)) throw failure
      } catch (error: unknown) {
        signal.throwIfAborted()
        if (error instanceof LlmError) throw error
        if (timeoutOf(timer.signal, DISCOVERY_TIMEOUT) !== undefined) {
          failure = new LlmError(`${subject} did not finish model discovery within ${policy.timeoutMs} ms`, 'DISCOVERY_FAILED', { cause: error })
        } else {
          failure = new LlmError(`could not complete the model listing GET to ${subject}`, 'DISCOVERY_FAILED', { cause: error })
        }
      }
    }
    if (attempt >= policy.maxRetries) throw failure
    const wait = Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** attempt)
    await delay(wait, undefined, { signal })
  }
}

function anthropicCursor(body: unknown): string | undefined {
  const { has_more: more, last_id: lastId } = body as { has_more?: unknown; last_id?: unknown }
  if (more === undefined || more === false) return undefined
  if (more === true && typeof lastId === 'string' && lastId.trim().length > 0 && lastId.length <= MAX_CURSOR_LENGTH) return lastId
  throw new LlmError('the endpoint returned invalid Anthropic model pagination fields', 'DISCOVERY_FAILED')
}

/**
 * Read a draft's catalog or interrogate its listing endpoint. Live results are
 * not saved. Cancellation and any page failure reject without a partial result.
 * @param request - the endpoint, protocol, and one-shot credential to use.
 * @param storedProfile - optional Host-owned profile. Its headers and credential
 *   apply only to the stored listing URL and protocol; a draft key replaces the credential.
 * @param policy - configured retry and timeout budgets; omission uses the default discovery policy.
 * @returns the advertised models in endpoint order.
 * @throws LlmError when the protocol has no readable listing, the endpoint
 *   refuses or fails the request, the reply is not a model listing, or the caller aborts.
 */
export async function discoverModels(
  request: LlmModelDiscoveryOperation,
  storedProfile?: () => StoredModelDiscoveryProfile | undefined,
  policy: ModelDiscoveryPolicy = DEFAULT_MODEL_DISCOVERY_POLICY,
): Promise<readonly LlmDiscoveredModel[]> {
  const { provider, baseURL, signal } = request
  if (signal?.aborted) throw aborted(signal.reason)
  const nativeListing = provider === 'openai' || provider === 'anthropic'
  const installed = provider === undefined ? undefined : catalogModels(provider)
  if (!(nativeListing && baseURL) && installed !== undefined && (nativeListing || installed.size > 0)) {
    return [...installed.values()].map(discoveredCatalogModel)
  }
  if (baseURL === undefined || baseURL.length === 0) {
    throw new LlmError(
      `pi-ai ships no catalog for provider "${request.provider ?? ''}", so its models can only come from its`
      + " endpoint; set a baseURL, or enter this provider's models by hand",
      'DISCOVERY_FAILED',
    )
  }
  const api = listingApi(provider, request.api)
  if (!LISTABLE_PROTOCOLS.has(api)) {
    throw new LlmError(
      `pi-ai protocol "${api}" has no model listing this build can read; enter this provider's models by hand`,
      'DISCOVERY_UNSUPPORTED',
    )
  }
  const url = listingUrl(baseURL, api)
  if (url === undefined) {
    throw new LlmError('model discovery requires an absolute HTTP(S) baseURL without credentials, a query, or a fragment', 'DISCOVERY_FAILED')
  }
  const stored = boundProfile(storedProfile?.(), provider, api, url)
  using overall = deadline(signal, policy.totalTimeoutMs, TOTAL_DISCOVERY_TIMEOUT)
  try {
    const headers = await discoveryHeaders(api, request.apiKey, stored, overall.signal)
    return await discoverAtEndpoint(url, api, installed, headers, policy, overall.signal)
  } catch (error: unknown) {
    if (signal?.aborted) throw aborted(error)
    if (timeoutOf(overall.signal, TOTAL_DISCOVERY_TIMEOUT) !== undefined) {
      throw new LlmError(`the model listing did not finish within ${policy.totalTimeoutMs} ms`, 'DISCOVERY_FAILED', { cause: error })
    }
    throw error
  }
}

async function discoveryHeaders(
  api: string,
  typedKey: string | undefined,
  stored: StoredModelDiscoveryProfile | undefined,
  signal: AbortSignal,
): Promise<Headers> {
  let supplied = typedKey
  if (supplied === undefined && stored !== undefined) {
    supplied = await withSignal(signal, () => stored.resolveApiKey())
  }
  const apiKey = supplied === undefined ? undefined : usableProbeKey(supplied)
  const headers = new Headers(Object.entries(stored?.headers ?? {}))
  headers.set('accept', 'application/json')
  if (api === 'anthropic-messages') {
    headers.set('anthropic-version', ANTHROPIC_VERSION)
    if (apiKey !== undefined) headers.set('x-api-key', apiKey)
  } else if (api === 'google-generative-ai') {
    if (apiKey !== undefined) headers.set('x-goog-api-key', apiKey)
  } else if (apiKey !== undefined) {
    headers.set('authorization', `Bearer ${apiKey}`)
  }
  for (const [name, value] of Object.entries(attributionHeaders())) headers.set(name, value)
  return headers
}

async function discoverAtEndpoint(
  url: URL,
  api: string,
  installed: ReadonlyMap<string, Model<Api>> | undefined,
  headers: Headers,
  policy: ModelDiscoveryPolicy,
  signal: AbortSignal,
): Promise<readonly LlmDiscoveredModel[]> {
  const catalogEntry = (id: string): LlmDiscoveredModel | undefined => {
    const model = installed?.get(id)
    if (model === undefined || model.api !== api || listingUrl(model.baseUrl, api)?.href !== url.href) return undefined
    return discoveredCatalogModel(model)
  }
  const models: LlmDiscoveredModel[] = []
  const seenCursors = new Set<string>()
  const pageUrl = new URL(url)
  let remainingBytes = MAX_RESPONSE_BYTES
  for (let page = 1; page <= MAX_LISTING_PAGES; page++) {
    const { text, bytes } = await fetchListingPage(pageUrl, headers, remainingBytes, policy, signal)
    remainingBytes -= bytes
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch (error: unknown) {
      throw new LlmError('the endpoint did not answer with JSON', 'DISCOVERY_FAILED', { cause: error })
    }
    if (api === 'google-generative-ai') return readGeminiListing(body)
    const listed = readListing(body, api, catalogEntry)
    if (api !== 'anthropic-messages') return listed

    for (const model of listed) models.push(model)
    const cursor = anthropicCursor(body)
    if (cursor === undefined) return models
    if (seenCursors.has(cursor)) {
      throw new LlmError('the endpoint repeated an Anthropic model pagination cursor', 'DISCOVERY_FAILED')
    }
    seenCursors.add(cursor)
    pageUrl.searchParams.set('after_id', cursor)
  }
  throw new LlmError(`the endpoint advertised more than ${MAX_LISTING_PAGES} model listing pages`, 'DISCOVERY_FAILED')
}

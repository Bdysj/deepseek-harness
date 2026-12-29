/** Private preference isolation and live suggestions over a keyless provider. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime, { createUserMessage, createAssistantMessage, LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { expect, it, onTestFinished, vi } from 'vitest'
import { filterReply, PhraseStore } from '../src/phrases.ts'
import { PredictionController } from '../src/prediction.ts'

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-input-'))
  onTestFinished(() => { rmSync(dir, { recursive: true, force: true }) })
  return dir
}

const config = { enabled: true, learning: true, route: { provider: 'mock', model: 'small' }, days: 90 }
const synthetic = '好的，请继续。'
const fallback = '请继续。'

it('shares only aggregate style in the same workspace and forgets deleted chats', () => {
  const dir = home()
  const db = new PhraseStore(dir)
  db.snapshot({ action: 'save', config })
  db.learn(config, 'one', 'red', synthetic)
  db.learn(config, 'two', 'red', synthetic)
  db.close()
  const reopened = new PhraseStore(dir)
  const fresh = new PhraseStore(home())
  try {
    expect(reopened.settings()).toEqual(config)
    expect(reopened.style('red', 90)).toContain('polite')
    expect(reopened.style('blue', 90)).toBe('')
    expect(JSON.stringify(reopened.snapshot())).not.toContain(synthetic)
    expect(fresh.settings()).toMatchObject({ enabled: true, followEffort: 'auto', learning: false })
    reopened.forget('one')
    expect(reopened.style('red', 90)).toBe('')
  } finally {
    reopened.close()
    fresh.close()
  }
})

it('persists opt-out and chat reasoning preferences without retaining a pinned provider', () => {
  const dir = home()
  const db = new PhraseStore(dir)
  const follow = { enabled: false, followEffort: 'current', learning: false, days: 90 }
  try {
    db.snapshot({ action: 'save', config })
    expect(() => db.snapshot({ action: 'save', config: { ...config, followEffort: 'auto' } })).toThrow()
    expect(db.settings()).toEqual(config)
    db.snapshot({ action: 'save', config: follow })
  } finally {
    db.close()
  }
  const reopened = new PhraseStore(dir)
  try {
    expect(reopened.settings()).toEqual(follow)
    const enabled = { ...follow, enabled: true, followEffort: 'low' }
    expect(reopened.snapshot({ action: 'save', config: enabled }).config).toEqual(enabled)
  } finally {
    reopened.close()
  }
})

it('ignores secrets, pasted material and expired observations', () => {
  const db = new PhraseStore(home())
  try {
    for (const text of ['请继续。123456', '请继续，这是企业名称。', '/command', 'a@b.example', '请继续\n测试', 'sk-test']) {
      db.learn(config, 'a', 'red', text)
    }
    expect(db.style('red', 90)).toBe('')
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 100 * 86400000)
    db.learn(config, 'a', 'red', synthetic)
    db.learn(config, 'a', 'red', synthetic)
    now.mockRestore()
    expect(db.style('red', 90)).toBe('')
    expect(db.style('red', 180)).not.toBe('')
    db.snapshot({ action: 'clear' })
    expect(db.style('red', 180)).toBe('')
  } finally {
    db.close()
  }
})

it('keeps technical terms and formatting while excluding explicit secrets', () => {
  const technical = '检查密码逻辑和 Token 预算。\n不要发布或删除。检查 `src/user_input.ts`'
  expect(filterReply(technical)).toBe(technical)
  for (const text of ['NONE', '密码: abcdef', 'api_key=example']) expect(filterReply(text)).toBe('')
})

class TestProvider extends LlmAdapter {
  requests: GenerateOptions[] = []
  text = '请继续。'
  capped = false
  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: this.text }
    yield { type: 'usage', usage: this.capped
      ? { inputTokens: 2, outputTokens: 200, cacheReadTokens: 889 }
      : { inputTokens: 12, outputTokens: 4 } }
    yield { type: 'finish', reason: this.capped ? { kind: 'max-tokens' } : { kind: 'stop' } }
  }
}

async function boot() {
  const ctx = new Context()
  ctx.provide('profileContext', { home: home() } as never)
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(PredictionController)
  const adapter = new TestProvider()
  ctx.llm.registerAdapter(['mock'], adapter)
  const session = await createLiveSession(ctx, { id: brandString<SessionId>('suggestions') })
  let turn = 0
  function reply(prompt: string, answer: string) {
    turn++
    session.append('turn/start', { turn })
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('assistant/message', { turn, step: 1, stream: [], message: createAssistantMessage({
      content: [{ type: 'text', text: answer }], source: { provider: 'main', model: 'ordinary' },
    }) }, { surfaceOp: 'append' })
    session.append('turn/end', { turn, reason: { kind: 'completed' } })
  }
  const api = ctx.predictionController
  return { api, session, ctx, adapter, reply, request: () => api.suggest(session.id, undefined, new AbortController().signal) }
}

it('uses the explicit model even for familiar questions and accepts only one request per reply', async () => {
  const { api, request, reply, adapter } = await boot()
  reply('示例', '需要我继续吗？')
  expect(await request()).toBeNull()
  api.preferences({ action: 'save', config })
  expect(await request()).toBeNull()
  reply('示例', '需要我继续吗？')
  expect((await request())?.text).toBe(fallback)
  expect((await request())?.text).toBe(fallback)
  expect(adapter.requests).toHaveLength(1)
})

it('keeps benign discussion while redacting credentials and code fences', async () => {
  const { api, request, reply, session } = await boot()
  api.preferences({ action: 'save', config })
  reply('设计组合机制', '不会覆盖，不会清空。\n```text\nprivate-code\n```\n密码: abcdef\n下一步考虑羁绊。')
  expect((await request())?.text).toBe(fallback)
  const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
  expect(record.data.input).toContain('不会覆盖')
  expect(record.data.input).not.toMatch(/abcdef|private-code/u)
})

it('reads old conversations only after a deliberate review and deduplicates across reopen', async () => {
  const { api, session, reply, adapter } = await boot()
  api.preferences({ action: 'save', config })
  reply('first', '旧话题')
  reply('second', '最新地址')
  const review = () => api.suggest(session.id, { turn: 1, progress: 0 }, new AbortController().signal)
  expect(await review()).toBeNull()
  expect(adapter.requests).toHaveLength(0)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 610000)
  try {
    const result = await Promise.all([review(), review()])
    expect(result.filter(Boolean)).toHaveLength(1)
    expect((await review())?.text).toBe(fallback)
    expect(adapter.requests).toHaveLength(1)
    const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
    expect(record.data.input).toContain('旧话题')
    expect(record.data.input).toContain('最新地址')
    expect(api.preferences(undefined).last?.status).toBe('generated')
  } finally {
    now.mockRestore()
  }
})

it('logs one bounded, tool-free request and omits local personal phrases', async () => {
  const { api, session, request, reply, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'mock', model: 'small' } } })
  reply('甲'.repeat(600), '乙'.repeat(900))
  const result = await Promise.all([request(), request()])
  expect(result[0]).toEqual(result[1])
  expect(adapter.requests).toHaveLength(1)
  const call = adapter.requests[0]!
  expect(call).toMatchObject({ model: 'small', provider: 'mock', maxTokens: 300, purpose: 'prompt-prediction' })
  expect(call.tools).toBeUndefined()
  expect(JSON.stringify(call)).not.toContain('私有测试短语')
  const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
  expect(Buffer.byteLength(record.data.input + record.data.system)).toBeLessThanOrEqual(2000)
  expect(api.preferences(undefined).counts).toMatchObject({ tokens: 16, calls: 1 })
})

it('never substitutes the conversation model for a missing or unavailable route', async () => {
  const { api, reply, request, adapter } = await boot()
  expect(() => api.preferences({ action: 'save', config: { ...config, route: undefined } })).toThrow()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'missing', model: 'unknown' } } })
  reply('示例', '需要我继续吗？')
  expect(await request()).toBeNull()
  expect(await request()).toBeNull()
  expect(api.preferences(undefined).counts).toMatchObject({ errors: 1 })
  expect(adapter.requests).toHaveLength(0)
})

it('cancels a pending prediction before dispatch on typing, a new turn or disabled settings', async () => {
  const { api, session, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'mock', model: 'small' } } })
  reply('示例', '这里是一些想法。')
  const controller = new AbortController()
  const pending = api.suggest(session.id, undefined, controller.signal)
  controller.abort()
  expect(await pending).toBeNull()
  reply('示例', '这里是一些想法。')
  const stale = request()
  reply('继续', '还有一些想法。')
  expect(await stale).toBeNull()
  const disabled = request()
  api.preferences({ action: 'save', config: { ...config, enabled: false } })
  expect(await disabled).toBeNull()
  expect(adapter.requests).toHaveLength(0)
})

it('does not learn rejected, unsubmitted or unchanged replies as new expressions', async () => {
  const { api, session, request, reply } = await boot()
  api.preferences({ action: 'save', config })
  reply('示例', '需要我继续吗？')
  const first = await request()
  api.feedback(session.id, first!.id, 'dismissed')
  api.feedback(session.id, first!.id, 'accepted')
  expect(api.preferences(undefined)).toMatchObject({ counts: { dismissed: 1, generated: 1 } })
  reply('说明项目名称', '需要我继续吗？')
  const second = await request()
  api.feedback(session.id, second!.id, 'accepted')
  expect(api.preferences(undefined).counts['direct']).toBeUndefined()
  reply(second!.text, '需要我继续吗？')
  expect(api.preferences(undefined)).toMatchObject({ counts: { accepted: 1, direct: 1 } })
})

it('limits the eligible window and avoids model dispatch for sensitive requests', async () => {
  const { api, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'mock', model: 'small' } } })
  reply('示例', '需要我继续吗？')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
  expect(await request()).toBeNull()
  clock.mockRestore()
  reply('密码: abcdef', '需要我继续吗？')
  expect(await request()).toBeNull()
  expect(adapter.requests).toHaveLength(0)
})

it.each(['local', 'model', 'hybrid'])('migrates the saved %s mode without enabling new paid traffic', (mode) => {
  const dir = home()
  new PhraseStore(dir).close()
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const raw = new DatabaseSync(join(dir, 'storages', 'prompt-prediction', 'preferences.sqlite'))
  const route = { ...config.route, reasoningEffort: 'high' }
  raw.prepare('INSERT INTO settings VALUES (1,?)').run(JSON.stringify({
    enabled: true, mode, global: false, workspace: true, days: 90, route,
  }))
  raw.close()
  const db = new PhraseStore(dir)
  try {
    expect(db.settings()).toEqual({ ...config, route, enabled: mode !== 'local' })
  } finally {
    db.close()
  }
})

it('includes the reading position and final outcome in a bounded long-turn review', async () => {
  const { api, session, reply } = await boot()
  api.preferences({ action: 'save', config })
  reply('讨论', '开头。'.repeat(500) + '中间主题' + '结尾。'.repeat(500))
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 610000)
  try {
    await api.suggest(session.id, { turn: 1, progress: 0.5 }, new AbortController().signal)
    const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
    expect(record.data.input).toContain('中间主题')
    expect(record.data.input).toContain('结尾。')
    expect(Buffer.byteLength(record.data.system + record.data.input)).toBeLessThanOrEqual(1900)
  } finally {
    now.mockRestore()
  }
})

it.each([
  ['请继续。', true, 'completeAtLimit', '请继续。'],
  ['请继续修改到', true, 'completeAtLimit', '请继续修改到'],
  ['请继续。然后把', true, 'completeAtLimit', '请继续。然后把'],
  ['', true, 'budget', undefined],
  ['请删除。', true, 'completeAtLimit', '请删除。'],
  ['', false, 'emptyResponse', undefined],
  ['NONE', false, 'noSuggestion', undefined],
] as const)('classifies %s at output cap %s as %s', async (text, capped, status, suggestion) => {
  const { api, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config })
  adapter.text = text
  adapter.capped = capped
  reply('问题', '回答')
  expect((await request())?.text).toBe(suggestion)
  expect((await request())?.text).toBe(suggestion)
  expect(adapter.requests).toHaveLength(1)
  expect(api.preferences(undefined).last).toMatchObject({
    status, route: config.route, input: capped ? 891 : 12, output: capped ? 200 : 4, maxTokens: 300,
  })
})

it('does not spend another prediction after failure until the next user turn', async () => {
  const { api, session, reply, adapter } = await boot()
  api.preferences({ action: 'save', config })
  reply('问题', '回答')
  adapter.capped = true
  adapter.text = ''
  const review = () => api.suggest(session.id, { turn: 1, progress: 0.5 }, new AbortController().signal)
  let time = Date.now() + 610000
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => time)
  try {
    expect(await review()).toBeNull()
    time += 59999
    expect(await review()).toBeNull()
    expect(api.preferences(undefined).last?.status).toBe('budget')
    expect(adapter.requests).toHaveLength(1)
    time += 86400000
    expect(await review()).toBeNull()
    expect(adapter.requests).toHaveLength(1)
    reply('继续', '新结果')
    time += 86400000
    adapter.text = '继续。'
    const old = await review()
    expect(old?.text).toBe('继续。')
    time += 86400000
    expect(await review()).toEqual(old)
    expect(adapter.requests).toHaveLength(2)
  } finally {
    clock.mockRestore()
  }
})

it('restores only text-free diagnostics on restart and clears them with the counters', () => {
  const dir = home()
  const store = new PhraseStore(dir)
  store.record({ route: config.route, source: 'review', duration: 300, input: 891, output: 200, maxTokens: 200, status: 'budget' })
  store.close()
  const db = new PhraseStore(dir)
  try {
    expect(db.snapshot().last).toMatchObject({ status: 'budget', output: 200 })
    expect(db.snapshot({ action: 'clear' }).last).toBeUndefined()
  } finally {
    db.close()
  }
})

it('includes older constraints only when the same conversation has enough room', async () => {
  const samples = []
  for (const inputLimit of [2000, 20000]) {
    const { api, session, reply, request, adapter } = await boot()
    api.preferences({ action: 'save', config: { ...config, inputLimit, outputLimit: 500 } })
    for (let n = 1; n <= 18; n++) {
      reply(n === 7 ? '必须保留纸质审核单' : n === 9 ? '审批流程使用蓝色回执联' : '请分析本轮数据和下一步安排',
        '每次执行后需要汇总本轮处理的数据。'.repeat(12) + '\n密码: private-header')
    }
    reply('请继续完善流程。', '下一步复核审批结果。')
    expect((await request())?.text).toBe(fallback)
    expect(adapter.requests).toHaveLength(1)
    expect(adapter.requests[0]?.maxTokens).toBe(500)
    const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
    const bytes = Buffer.byteLength(record.data.input + record.data.system)
    expect(bytes).toBeLessThanOrEqual(inputLimit - 100)
    expect(record.data.input).not.toContain('private-header')
    expect(record.data.input).toContain('下一步复核审批结果')
    const turns = api.preferences(undefined).last?.turns ?? 0
    const constraint = record.data.input.includes('保留纸质审核单')
    samples.push({ inputLimit, turns, bytes, constraint, detail: record.data.input.includes('蓝色回执联') })
  }
  console.log('Prediction context coverage', samples)
  expect(samples[0]?.constraint).toBe(true)
  expect(samples[0]?.detail).toBe(false)
  expect(samples[1]?.detail).toBe(true)
  expect(samples[0]?.turns).toBeLessThan(19)
  expect(samples[1]?.constraint).toBe(true)
  expect(samples[1]?.turns).toBe(19)
})

it('bounds custom limits by the provider window and counts acceptance against the requested budget', async () => {
  const { ctx, api, session, reply, request, adapter } = await boot()
  for (const inputLimit of [0, 999, 1000.25, 128001]) {
    expect(() => api.preferences({ action: 'save', config: { ...config, inputLimit } })).toThrow()
  }
  for (const outputLimit of [0, 63, 80.5, 8193]) {
    expect(() => api.preferences({ action: 'save', config: { ...config, outputLimit } })).toThrow()
  }
  const limits = { inputLimit: 20000, outputLimit: 900 }
  api.preferences({ action: 'save', config: { ...config, ...limits } })
  expect(api.preferences(undefined).config).toMatchObject(limits)
  vi.spyOn(ctx.llm, 'resolveModelInfo').mockResolvedValue({
    provider: 'mock', id: 'small', name: 'Small', context: { contextWindow: 4096 }, defaultMaxTokens: 512,
  })
  reply('继续检查', '上一轮已处理。'.repeat(3000))
  adapter.text = '先核对项目编号。'.repeat(28)
  const hint = await request()
  expect(hint?.text).toBe(adapter.text)
  expect(api.preferences(undefined).last).toMatchObject({ inputLimit: 3584, maxTokens: 512 })
  const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
  expect(Buffer.byteLength(record.data.input + record.data.system)).toBeLessThanOrEqual(3484)
  api.feedback(session.id, hint!.id, 'accepted')
  api.feedback(session.id, hint!.id, 'accepted')
  expect(api.preferences(undefined).counts).toMatchObject({ 'generated:20000/900': 1, 'accepted:20000/900': 1 })
})

it('expands context around the reviewed passage while retaining the latest correction', async () => {
  for (const inputLimit of [2000, 20000]) {
    const { api, session, reply } = await boot()
    api.preferences({ action: 'save', config: { ...config, inputLimit } })
    reply('起始任务', '旧项目已归档。')
    reply('查看业务约定', '第六期编号为绿茶。' + '这是复核背景。'.repeat(100) + '本期记录。'.repeat(100))
    reply('更正为红茶', '红茶已确认。')
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 610000)
    try {
      await api.suggest(session.id, { turn: 2, progress: 0.5 }, new AbortController().signal)
      const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
      const reading = record.data.input.split('Reading: ')[1]?.split('\nUser:')[0] ?? ''
      expect(reading.includes('绿茶')).toBe(inputLimit === 20000)
      expect(record.data.input.endsWith('红茶已确认。')).toBe(true)
    } finally {
      now.mockRestore()
    }
  }
})

it('shares a live hint with history reviews until accepted, dismissed or superseded', async () => {
  const { api, session, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config })
  adapter.text = '检查 API 密码逻辑、降低 Token 消耗，暂时不要发布'
  reply('检查密码逻辑和 Token 消耗', '回顾 API 配置')
  const live = await request()
  expect(live?.text).toBe(adapter.text)
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400000)
  try {
    const review = () => api.suggest(session.id, { turn: 1, progress: 0.8 }, new AbortController().signal)
    expect(await review()).toEqual(live)
    api.feedback(session.id, live!.id, 'accepted')
    expect(await review()).toBeNull()
    expect(adapter.requests).toHaveLength(1)
    reply('处理新需求', '好的')
    const next = await request()
    expect(next?.id).not.toBe(live?.id)
    expect(adapter.requests).toHaveLength(2)
  } finally {
    clock.mockRestore()
  }
})

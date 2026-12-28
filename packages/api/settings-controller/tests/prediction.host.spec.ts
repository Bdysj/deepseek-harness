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
import { filterReply, nextAction, PhraseStore } from '../src/phrases.ts'
import { PredictionController } from '../src/prediction.ts'

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-input-'))
  onTestFinished(() => { rmSync(dir, { recursive: true, force: true }) })
  return dir
}

const config = { enabled: true, global: true, workspace: true, mode: 'hybrid' as const, days: 90 }
const synthetic = '好的，请继续。'
const fallback = '请继续。'

it('retains opted-in replies on restart and isolates a fresh user', () => {
  const dir = home()
  const db = new PhraseStore(dir)
  expect(db.settings()).toMatchObject({ enabled: false, global: false, workspace: false })
  db.snapshot({ action: 'save', config })
  db.learn(config, 'one', 'red', 'continue', synthetic, false)
  expect(db.choose(config, 'red', 'continue', fallback)).toBe(fallback)
  db.learn(config, 'two', 'red', 'continue', synthetic, false)
  db.close()
  const reopened = new PhraseStore(dir)
  const fresh = new PhraseStore(home())
  try {
    expect(reopened.settings()).toEqual(config)
    expect(reopened.choose(config, 'blue', 'continue', fallback)).toBe(synthetic)
    expect(reopened.choose({ ...config, global: false }, 'blue', 'continue', fallback)).toBe(fallback)
    expect(reopened.choose({ ...config, global: false }, 'red', 'continue', fallback)).toBe(synthetic)
    expect(fresh.snapshot()).toMatchObject({ config: { enabled: false }, phrases: [], counts: {} })
    reopened.forget('one')
    expect(reopened.choose(config, 'red', 'continue', fallback)).toBe(fallback)
    reopened.forget('two')
    expect(reopened.snapshot().phrases).toEqual([])
  } finally {
    reopened.close()
    fresh.close()
  }
})

it('rejects pasted material, expires learned replies and preserves manually pinned text until cleared', () => {
  const db = new PhraseStore(home())
  try {
    for (const text of ['请继续。' + '123456', '请继续，这是企业名称。', '/command', 'a@b.example', '请继续\n测试', 'sk-test']) {
      db.learn(config, 'a', 'red', 'continue', text, false)
    }
    expect(db.snapshot().phrases).toEqual([])
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 100 * 86400000)
    db.learn(config, 'a', 'red', 'continue', synthetic, false)
    db.snapshot({ action: 'pin', text: '再说明一下。', intent: 'explain' })
    now.mockRestore()
    expect(db.snapshot().phrases).toHaveLength(1)
    db.snapshot({ action: 'pin', previous: '再说明一下。', text: '请展开。', intent: 'explain' })
    expect(db.choose(config, 'blue', 'explain', '请解释。')).toBe('请展开。')
    expect(db.snapshot({ action: 'clear' }).phrases).toEqual([])
  } finally {
    db.close()
  }
})

it('declines sensitive and ambiguous local actions and filters provider output', () => {
  expect(nextAction('需要我删除文件吗？', '示例')).toBeUndefined()
  expect(nextAction('需要我开始执行吗？', '密码')).toBeUndefined()
  expect(nextAction('要不要执行还是继续讨论？', '示例')?.text).toBe('')
  for (const text of ['NONE', '授权删除', 'send it', 'ok\nok', '!!', 'a'.repeat(81)]) expect(filterReply(text)).toBe('')
})

class TestProvider extends LlmAdapter {
  requests: GenerateOptions[] = []
  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: '请继续。' }
    yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 4 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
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
  return { api, session, ctx, adapter, reply, request: () => api.suggest(session.id, new AbortController().signal) }
}

it('does not spend tokens for local actions, historical turns or repeated requests', async () => {
  const { api, session, ctx, request, reply, adapter } = await boot()
  const ask = '需要我继续吗？'
  reply('示例', ask)
  expect(await request()).toBeNull()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'mock', model: 'small' } } })
  expect(await request()).toBeNull()
  reply('示例', ask)
  const hint = await request()
  expect(hint?.text).toBe(fallback)
  api.feedback(session.id, hint!.id, 'accepted')
  reply(fallback, ask)
  expect(api.preferences(undefined).phrases).toEqual([])
  reply(synthetic, ask)
  reply(synthetic, ask)
  expect((await request())?.text).toBe(synthetic)
  expect(await request()).toBeNull()
  expect(adapter.requests).toHaveLength(0)
  api.preferences({ action: 'save', config: { ...config, enabled: false } })
  ctx.emit('workspace/session-deleted', { sessionId: session.id, sessionIds: [session.id] })
  expect(api.preferences(undefined).phrases).toEqual([])
})

it('logs one bounded, tool-free request and omits local personal phrases', async () => {
  const { api, session, request, reply, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, route: { provider: 'mock', model: 'small' } } })
  api.preferences({ action: 'pin', intent: 'review', text: '私有测试短语' })
  reply('甲'.repeat(600), '乙'.repeat(900))
  const result = await Promise.all([request(), request()])
  expect(result.filter(Boolean)).toHaveLength(1)
  expect(adapter.requests).toHaveLength(1)
  const call = adapter.requests[0]!
  expect(call).toMatchObject({ model: 'small', provider: 'mock', maxTokens: 64, purpose: 'prompt-prediction' })
  expect(call.tools).toBeUndefined()
  expect(JSON.stringify(call)).not.toContain('私有测试短语')
  const record = (await session.readEvents()).find(e => e.type === 'session/prompt-prediction-request')!
  expect(Buffer.byteLength(record.data.input + record.data.system)).toBeLessThanOrEqual(1000)
  expect(api.preferences(undefined).counts).toMatchObject({ tokens: 16, calls: 1 })
})

it('never substitutes the conversation model for a missing or unavailable route', async () => {
  const { api, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, mode: 'model' } })
  reply('示例', '需要我继续吗？')
  expect((await request())?.text).toBe(fallback)
  api.preferences({ action: 'save', config: { ...config, mode: 'model', route: { provider: 'missing', model: 'unknown' } } })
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
  const pending = api.suggest(session.id, controller.signal)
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
  expect(api.preferences(undefined)).toMatchObject({ phrases: [], counts: { dismissed: 1, generated: 1 } })
  reply('说明项目名称', '需要我继续吗？')
  const second = await request()
  api.feedback(session.id, second!.id, 'accepted')
  expect(api.preferences(undefined).phrases).toEqual([])
  reply(second!.text, '需要我继续吗？')
  expect(api.preferences(undefined)).toMatchObject({ phrases: [], counts: { accepted: 1, direct: 1 } })
})

it('limits the eligible window and avoids model dispatch for sensitive requests', async () => {
  const { api, reply, request, adapter } = await boot()
  api.preferences({ action: 'save', config: { ...config, mode: 'model', route: { provider: 'mock', model: 'small' } } })
  reply('示例', '需要我继续吗？')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11000)
  expect(await request()).toBeNull()
  clock.mockRestore()
  reply('密码', '需要我继续吗？')
  expect(await request()).toBeNull()
  expect(adapter.requests).toHaveLength(0)
})

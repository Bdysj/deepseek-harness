/** Start fixtures/NativeControlProbe.cs as a WinForms executable and set DSH_CUA_CHAT_FIXTURE to its path. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import ComputerUseRegistry from '@deepseek-ai/dsh-computer-use'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import Sandbox from '@deepseek-ai/dsh-sandbox-local'
import SandboxPolicy from '@deepseek-ai/dsh-sandbox-policy'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import { LlmAdapter, type ToolCallId, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, onTestFinished } from 'vitest'
import sharp from 'sharp'
import { z } from 'zod'
import * as Provider from '../src/index.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

class ImageAdapter extends LlmAdapter {
  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, inputModalities: ['text', 'image'] })
  }
  stream(): AsyncIterable<StreamChunk> { throw new Error('Desktop tests do not request model generation') }
}
const helperPath = process.env.DSH_CUA_DESKTOP_TEST_HELPER
const selector = process.env.DSH_CUA_CHAT_FIXTURE
it.skipIf(!helperPath || !selector)('reads a private Windows inventory fixture and writes its draft without system input', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cua-desktop-tool-'))
  const ctx = new Context()
  onTestFinished(async () => { try { await ctx.fiber.dispose() } finally { await rm(root, { recursive: true, force: true }) } })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(Sandbox)
  await ctx.plugin(SandboxPolicy, { mode: 'danger-full-access' })
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(ComputerUseRegistry)
  await ctx.plugin(SubprocessLocal)
  await ctx.plugin(LocalAttachmentStore, { dshHome: root })
  await ctx.plugin(UserQuestions)
  ctx.on('user-questions/request', async () => ({ answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }] }))
  await ctx.plugin(Provider, { helperPath: helperPath!, agentPreset: 'ptc', chatControl: {} })
  ctx.llm.registerAdapter(['desktop-test'], new ImageAdapter())
  const owner = await ctx.agents.create({ sessionId: brandString<SessionId>('desktop-screenshot'), agentOptions: { provider: 'desktop-test', model: 'vision' } })
  let sequence = 0
  const dispatch = async (name: string, args: object) => {
    const batch = await ctx.tools.execute({ agent: owner.agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: brandString<ToolCallId>(`probe-${++sequence}`), name, arguments: JSON.stringify(args) }] })
    const result = batch.results[0]!.result
    expect(result.isError).toBe(false)
    const image = result.content.find(block => block.type === 'image')
    expect(!!image).toBe(sequence === 1)
    const path = image && ctx.attachments.imageHostPath(image.attachment)
    const record = z.object({
      snapshot: z.string(), tree: z.string(), route: z.string().optional(), status: z.string().optional(),
    }).parse(result.value)
    return { ...record, path }
  }
  const first = await dispatch('deepshit_computer_use', { action: 'observe', app: selector, window: 'DSH NativeControlProbe', screenshot: true })
  if (!first.path) throw new Error('Desktop screenshot is missing')
  const { data, info } = await sharp(first.path).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixels: number[] = []
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i]! > 225 && data[i + 1]! < 35 && data[i + 2]! > 225) pixels.push(i / info.channels)
  }
  expect(pixels.length).toBeGreaterThan(100)
  const x = Math.floor(pixels.reduce((sum, p) => sum + p % info.width, 0) / pixels.length)
  const y = Math.floor(pixels.reduce((sum, p) => sum + Math.floor(p / info.width), 0) / pixels.length)
  const painted = await dispatch('deepshit_computer_use', {
    snapshot: first.snapshot, action: 'click', x, y,
  })
  expect(painted.route).toBe('background')
  expect(painted.tree).toContain('Window click without pointer')
  const view = () => dispatch('deepshit_computer_use', { action: 'read', app: selector, window: 'DSH NativeControlProbe' })
  const controls = await view()
  const button = /\[([^\]]+)\] Button .*?"Read inventory"/u.exec(controls.tree)
  expect(button, controls.tree).toBeTruthy()
  const second = await dispatch('deepshit_computer_use', { snapshot: controls.snapshot, action: 'invoke', element: button![1] })
  expect(second.tree).toContain('A102 available 32 minimum 50')
  expect(second.route).toBe('background')
  const fields = await view()
  const edit = /\[([^\]]+)\] Edit /u.exec(fields.tree)
  expect(edit, fields.tree).toBeTruthy()
  const draft = await dispatch('deepshit_computer_use', { snapshot: fields.snapshot, action: 'setValue', element: edit![1], text: 'A102 缺口 18' })
  expect(draft.tree).toContain('A102 缺口 18')
  expect(draft.status).toBe('verified')
  expect(draft.route).toBe('background')
  const run = async (args: object) => {
    const batch = await ctx.tools.execute({ agent: owner.agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: brandString<ToolCallId>(`probe-${++sequence}`), name: 'deepshit_computer_use', arguments: JSON.stringify(args) }] })
    const result = batch.results[0]!.result
    expect(result.isError, JSON.stringify(result.content)).toBe(false)
    return result
  }
  const focused = await run({ action: 'focus', snapshot: draft.snapshot, element: /\[([^\]]+)\] Edit /u.exec(draft.tree)![1] })
  // Windows reports the focus only while the probe is in front.
  expect(focused.value).toMatchObject({ dispatched: true, status: expect.stringMatching(/^(?:verified|unverified)$/u) as string })
  const screen = await run({ action: 'screen' })
  const picture = screen.content.find(block => block.type === 'image')
  const shown = picture && ctx.attachments.imageHostPath(picture.attachment)
  if (!shown) throw new Error('Display picture is missing')
  const display = await sharp(shown).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  let magenta = 0, black = 0
  for (let i = 0; i < display.data.length; i += display.info.channels) {
    const [red, green, blue] = display.data.subarray(i, i + 3)
    if (red! > 225 && green! < 35 && blue! > 225) magenta++
    if (red! + green! + blue! === 0) black++
  }
  // Only the probe is permitted, so the rest of the display stays black.
  expect(magenta).toBeGreaterThan(20)
  expect(black).toBeGreaterThan(display.info.width * display.info.height / 2)
  const stale = await ctx.tools.execute({ agent: owner.agent, signal: new AbortController().signal,
    calls: [{ type: 'tool-call', id: brandString<ToolCallId>('expired'), name: 'deepshit_computer_use',
      arguments: JSON.stringify({ snapshot: first.snapshot, action: 'invoke', element: button![1] }) }] })
  expect(stale.results[0]!.result.isError).toBe(true)
  expect(JSON.stringify(stale.results[0]!.result.content)).toContain('STALE_SNAPSHOT')
}, 60_000)

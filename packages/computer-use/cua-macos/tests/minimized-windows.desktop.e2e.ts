/** Opt-in check of chat control on a real minimized window through the signed helper. */
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import { brandString } from '@deepseek-ai/dsh-brand'
import ComputerUse from '@deepseek-ai/dsh-computer-use'
import { createUserMessage, LlmAdapter, type GenerateOptions, type LlmResolvedModelInfo, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'
import NodeRuntime from '@deepseek-ai/dsh-ptc-runtime-node'
import Sandbox from '@deepseek-ai/dsh-sandbox-local'
import SandboxPolicy from '@deepseek-ai/dsh-sandbox-policy'
import type { SessionId } from '@deepseek-ai/dsh-session'
import Subprocess from '@deepseek-ai/dsh-subprocess-local'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import { expect, it } from 'vitest'
import { z } from 'zod'
import * as Provider from '../src/index.ts'

const run = promisify(execFile)
const helperPath = process.env.DSH_CUA_TEST_HELPER
const app = 'Minimized Fixture'
const Report = z.object({ windowId: z.string(), minimized: z.boolean(), sent: z.number(), text: z.string(), log: z.string(),
  keys: z.number(), active: z.boolean() })
const View = z.object({ snapshot: z.string().optional(), tree: z.string().optional() }).loose()
type View = z.infer<typeof View>

/** The short reference that a view gives to a named control. */
function control(view: View, name: string): string {
  const id = new RegExp(`\\[(\\w+)\\] \\w+ [^\\n]*"${name}"`, 'u').exec(view.tree ?? '')?.[1]
  if (!id) throw new Error(`No control ${name} in ${JSON.stringify(view)}`)
  return id
}

// The case shares the real desktop. Run this opt-in file alone and leave the keyboard and mouse untouched.
it.skipIf(process.platform !== 'darwin' || helperPath === undefined)('works in a minimized window and returns it to the Dock after the turn', async () => {
  if (helperPath === undefined) throw new Error('Set DSH_CUA_TEST_HELPER to a signed helper application executable')
  const directory = await mkdtemp(join(tmpdir(), 'dsh-minimized-desktop-'))
  const contents = join(directory, `${app}.app/Contents`)
  const executable = join(contents, 'MacOS/MinimizedFixture')
  const ctx = new Context()
  let stop: (() => Promise<unknown>) | undefined
  try {
    await mkdir(join(contents, 'MacOS'), { recursive: true })
    await writeFile(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>test.dsh.minimized</string>
<key>CFBundleName</key><string>${app}</string>
<key>CFBundleExecutable</key><string>MinimizedFixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>`)
    await run('swiftc', [fileURLToPath(new URL('../native/tests/MinimizedFixture.swift', import.meta.url)), '-o', executable])
    const fixture = spawn(executable, { stdio: ['pipe', 'pipe', 'inherit'] })
    const exited = once(fixture, 'exit')
    stop = () => { fixture.stdin.end(); return exited }
    const lines = createInterface({ input: fixture.stdout })
    await once(lines, 'line')
    const ask = async (line: string) => {
      const reply = once(lines, 'line')
      fixture.stdin.write(line + '\n')
      return Report.parse(JSON.parse(String((await reply)[0])))
    }
    const minimize = async () => {
      await ask('minimize')
      await expect.poll(async () => (await ask('state')).minimized, { timeout: 5000 }).toBe(true)
    }

    let previous: View = {}
    const reports: { view: View; fixture: z.infer<typeof Report> }[] = []
    const steps: ((view: View) => Record<string, unknown>)[] = [
      () => ({ action: 'observe', app }),
      view => ({ action: 'setValue', snapshot: view.snapshot, element: control(view, 'Message'), text: 'hi' }),
      () => ({ action: 'observe', app }),
      view => ({ action: 'click', snapshot: view.snapshot, element: control(view, 'Send') }),
      () => ({ action: 'screenshot', app }),
      view => ({ action: 'click', snapshot: view.snapshot, element: control(view, 'Send') }),
    ]
    const finished = Promise.withResolvers<undefined>()
    /** Chooses each call from the preceding result, as a model does. */
    class Model extends LlmAdapter {
      private index = 0
      override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
        return Promise.resolve({ provider, id: model, name: model, inputModalities: ['text', 'image'] })
      }

      async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
        const last = options.messages.at(-1)
        const result = last?.role === 'tool' ? last.content.find(block => block.type === 'text') : undefined
        if (last?.role === 'tool' && last.isError) finished.reject(new Error(`Step ${this.index} failed: ${JSON.stringify(last.content)}`))
        if (this.index > 0) {
          previous = View.parse(JSON.parse(result?.type === 'text' ? result.text : '{}'))
          reports.push({ view: previous, fixture: await ask('state') })
        }
        const step = steps[this.index++]
        if (!step) { finished.resolve(undefined); yield { type: 'finish', reason: { kind: 'stop' } }; return }
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: brandString<ToolCallId>(`step-${this.index}`),
          name: 'deepshit_computer_use', arguments: JSON.stringify(step(previous)) } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      }
    }
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
    await ctx.plugin(LocalAttachmentStore, { dshHome: directory })
    await ctx.plugin(Subprocess)
    await ctx.plugin(Sandbox)
    await ctx.plugin(SandboxPolicy, { mode: 'danger-full-access' })
    await ctx.plugin(NodeRuntime)
    await ctx.plugin(ComputerUse)
    await ctx.plugin(UserQuestions)
    ctx.on('user-questions/request', async () => ({ answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }] }))
    await ctx.plugin(Provider, { helperPath, chatControl: {} })
    expect(await ctx.cuaAccess.systemStatus()).toMatchObject({ accessibility: true, screenRecording: true })
    await mountAgentLoopTestHarness(ctx)
    ctx.llm.registerAdapter(['desktop-fixture'], new Model())
    await minimize()
    const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('desktop-minimized'), meta: { cwd: directory },
      agentOptions: { provider: 'desktop-fixture', model: 'fixture' } })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Send hi' }], source: { kind: 'user' } }))
    await finished.promise

    const [observed, filled, , sent, pictured, resent] = reports
    expect(observed).toMatchObject({ view: { minimized: true }, fixture: { minimized: true } })
    expect(filled).toMatchObject({ view: { status: 'verified' }, fixture: { minimized: true, text: 'hi' } })
    expect(sent).toMatchObject({ fixture: { minimized: true, sent: 1, log: 'Log: 1 hi' } })
    expect(pictured).toMatchObject({ view: { restored: true }, fixture: { minimized: false, active: false } })
    expect(resent).toMatchObject({ fixture: { minimized: false, sent: 2, active: false } })
    await expect.poll(async () => (await ask('state')).minimized, { timeout: 10_000 }).toBe(true)
    expect(await ask('state')).toMatchObject({ sent: 2, keys: 0, active: false })
  } finally {
    try { await ctx.fiber.dispose() } finally {
      try { await stop?.() } finally { await rm(directory, { recursive: true, force: true }) }
    }
  }
}, 120_000)

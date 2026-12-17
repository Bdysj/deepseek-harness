/** The per-Session directory: creation, sandbox grant, model guidance, measurement, and removal with the Session. */
import { access, chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createLiveSession, registerTestAgent, unsupportedInbox, unsupportedModel } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { DSH_HOME_ENV } from '@deepseek-ai/dsh-home-paths'
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import type { SessionId } from '@deepseek-ai/dsh-session'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import WorkingDirectoryService from '@deepseek-ai/dsh-working-directory'
import SessionScratchService from '../src/index.ts'

const CONTEXT = 'session-scratch:directory'
const id = (value: string): SessionId => brandString<SessionId>(value)
const cleanups: (() => Promise<unknown>)[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function harness(defaultRoot = false) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'dsh-session-scratch-')))
  vi.stubEnv(DSH_HOME_ENV, join(base, 'home'))
  cleanups.push(() => rm(base, { recursive: true, force: true }))
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(LocalFileSystem, { cwd: base })
  await ctx.plugin(SandboxPolicyService, { mode: 'workspace-write', workspaceRoot: base })
  await ctx.plugin(WorkingDirectoryService)
  await ctx.plugin(SessionScratchService, defaultRoot ? {} : { root: join(base, 'scratch') })

  const agent = async (name: string): Promise<{ agent: Agent; dispose: () => Promise<void> }> => {
    const session = await createLiveSession(ctx, { id: id(name), meta: { cwd: base } })
    const live: Agent = {
      id: session.id, session, options: {}, status: 'idle', ctx: ctx.plugin(() => {}).ctx,
      model: unsupportedModel(), inbox: unsupportedInbox(),
      send() {}, followup() {}, steer() {}, inject() {}, cancel() {},
      whenIdle: async () => {}, runMaintenance: task => task(new AbortController().signal),
    }
    const registration = registerTestAgent(ctx, live)
    await registration
    return { agent: live, dispose: async () => { await registration() } }
  }
  /** The entry the next model request of `target` carries; empty entries are not sent. */
  const guidance = async (target?: Agent): Promise<string | undefined> => {
    const assembly = await ctx.systemPrompt.assemble(target === undefined ? {} : { agent: target, signal: new AbortController().signal })
    return assembly.contexts.find(context => context.name === CONTEXT && context.text !== '')?.text
  }
  const roots = (target: Agent) => ctx.sandboxPolicy.resolve({ session: target.session }).additionalWritableRoots
  const deleteSessions = async (...sessionIds: SessionId[]): Promise<string[]> => {
    const retained: string[] = []
    await ctx.parallel('workspace/session-deleting', {
      sessionId: sessionIds[0]!, sessionIds, retain: (directory) => { retained.push(directory) },
    })
    return retained
  }
  return { ctx, base, scratch: ctx.sessionScratch, agent, guidance, roots, deleteSessions }
}

describe('a live Session', () => {
  it('gets its own writable directory, named in its model context, until its Agent is disposed', async () => {
    const { scratch, agent, guidance, roots } = await harness()
    const first = await agent('first')
    const second = await agent('second')
    const directory = scratch.directoryOf(id('first'))
    expect(await guidance(first.agent)).toContain(JSON.stringify(directory))
    await access(directory)
    expect(roots(first.agent)).toEqual([directory])
    expect(roots(second.agent)).toEqual([scratch.directoryOf(id('second'))])
    expect(scratch.directoryOf(id('second'))).not.toBe(directory)

    await first.dispose()
    expect(roots(first.agent)).toBeUndefined()
    await second.dispose()
    // The files stay for a later resume.
    await access(directory)
  })

  it('gets the directory back before the next request after a command removed it, under one grant', async () => {
    const { scratch, agent, guidance, roots } = await harness()
    const { agent: live } = await agent('removed')
    const text = await guidance(live)
    await rm(scratch.directoryOf(live.id), { recursive: true })
    expect(await guidance(live)).toBe(text)
    await access(scratch.directoryOf(live.id))
    expect(roots(live)).toHaveLength(1)
  })

  it('is told nothing while its commands run on another host or file tools cannot reach the directory', async () => {
    const { ctx, agent, guidance, roots } = await harness()
    const { agent: remote } = await agent('remote-commands')
    const host = vi.spyOn(ctx.workingDirectory, 'host').mockReturnValue({ id: 'builder', cwd: '/srv' })
    expect(await guidance(remote)).toBeUndefined()

    host.mockRestore()
    expect(await guidance(remote)).toBeDefined()
    vi.spyOn(ctx.fs, 'processPathFromHostPath').mockReturnValue(undefined)
    const { agent: unreachable } = await agent('remote-files')
    expect(await guidance(unreachable)).toBeUndefined()
    expect(roots(unreachable)).toBeUndefined()
  })

  it('works without a directory when it cannot be created, and logs the failure once', async () => {
    const { ctx, scratch, agent, guidance } = await harness()
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    await writeFile(scratch.directoryOf(id('blocked')), 'not a directory')
    const { agent: live } = await agent('blocked')
    expect(await guidance(live)).toBeUndefined()
    expect(await guidance(live)).toBeUndefined()
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Session 'blocked' has no scratch directory"))
  })

  it('leaves an assembly without an Agent alone', async () => {
    const { guidance } = await harness()
    expect(await guidance()).toBeUndefined()
  })
})

describe('measuring and deleting', () => {
  it('counts nested files without following symlinks, and a missing directory as empty', async () => {
    const { base, scratch } = await harness()
    const directory = scratch.directoryOf(id('measured'))
    await mkdir(join(directory, 'nested'), { recursive: true })
    await writeFile(join(directory, 'fix.py'), '12345')
    await writeFile(join(directory, 'nested', 'out.png'), '123')
    await writeFile(join(base, 'outside.bin'), 'x'.repeat(10_000))
    await symlink(base, join(directory, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
    const { signal } = new AbortController()
    const usage = await scratch.measure([id('measured'), id('never-used')], signal)
    expect(usage.files).toBe(3)
    expect(usage.bytes).toBeLessThan(1_000)
    expect(await scratch.measure([id('never-used')], signal)).toEqual({ files: 0, bytes: 0 })
    await expect(scratch.measure([id('measured')], AbortSignal.abort(new Error('closed')))).rejects.toThrow('closed')
  })

  it('removes exactly the deleted Sessions\' directories and never what a symlink points to', async () => {
    const { base, scratch, deleteSessions } = await harness()
    const project = join(base, 'project')
    await mkdir(project)
    await writeFile(join(project, 'main.ts'), 'keep')
    for (const name of ['root', 'child', 'other']) {
      await mkdir(scratch.directoryOf(id(name)), { recursive: true })
      await symlink(project, join(scratch.directoryOf(id(name)), 'project'), process.platform === 'win32' ? 'junction' : 'dir')
    }
    expect(await deleteSessions(id('root'), id('child'), id('never-used'))).toEqual([])
    await expect(access(scratch.directoryOf(id('root')))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(access(scratch.directoryOf(id('child')))).rejects.toMatchObject({ code: 'ENOENT' })
    await access(scratch.directoryOf(id('other')))
    await access(join(project, 'main.ts'))
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('reports a directory it cannot remove instead of failing the deletion', async () => {
    const { ctx, scratch, deleteSessions } = await harness()
    const directory = scratch.directoryOf(id('locked'))
    const locked = join(directory, 'locked')
    await mkdir(locked, { recursive: true })
    await writeFile(join(locked, 'file'), '')
    await chmod(locked, 0o500)
    cleanups.push(() => chmod(locked, 0o700))
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    expect(await deleteSessions(id('locked'))).toEqual([directory])
    expect(warn).toHaveBeenCalledOnce()
  })
})

it('keeps the directories under the Harness home cache by default', async () => {
  const { base, scratch } = await harness(true)
  expect(scratch.directoryOf(id('any')).startsWith(join(base, 'home', 'cache', 'session-scratch', 'session-'))).toBe(true)
})

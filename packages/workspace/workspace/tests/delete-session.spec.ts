/** Permanent Session deletion through the Workspace registry. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SESSION_FORMAT_VERSION, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import { SessionAlreadyOwnedError, type SessionPersistenceDeleteOptions } from '@deepseek-ai/dsh-session-persistence'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import WorkspaceRegistry, {
  WorkspaceActiveSessionError, WorkspaceSessionDeletionError, WorkspaceUnknownSessionError,
  type SessionDeletionRequest, type WorkspaceDomainState,
} from '../src/index.ts'

const id = (value: string): SessionId => brandString<SessionId>(value)
let directory: string
let contexts: Context[]

const header = (value: string, extra: Partial<SessionHeader> = {}): SessionHeader => ({
  version: SESSION_FORMAT_VERSION, id: id(value), createdAt: 0, isSeeded: false, cwd: directory, ...extra,
})
const child = (value: string, parent: string, origin: 'subagent' | 'side' = 'subagent'): SessionHeader =>
  header(value, { parentSession: id(parent), origin })

beforeEach(async () => {
  contexts = []
  directory = await realpath(await mkdtemp(join(tmpdir(), 'dsh-workspace-delete-')))
})
afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  await rm(directory, { recursive: true, force: true })
})

/** The real registry over an in-memory Session store whose live set and write owners a test controls. */
async function harness(stored: readonly SessionHeader[], options: {
  pool?: MemoryMediaPool
  loader?: unknown
  supportsDelete?: boolean
  live?: readonly SessionHeader[]
} = {}) {
  const pool = options.pool ?? new MemoryMediaPool()
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  const logs = new Map(stored.map(entry => [entry.id, entry]))
  const live = new Map((options.live ?? []).map(entry => [entry.id, { header: entry }]))
  const owned = new Set<SessionId>()
  const order: string[] = []
  ctx.provide('sessionPersistence', {
    supportsDelete: options.supportsDelete ?? true,
    list: () => Promise.resolve([...logs.values()].map(entry => ({ header: entry, revision: entry.id }))),
    delete: async (target: SessionId, request?: SessionPersistenceDeleteOptions) => {
      if (owned.has(target)) throw new SessionAlreadyOwnedError(target)
      await request?.beforeRemove?.()
      order.push(`log:${target}`)
      return logs.delete(target)
    },
  } as never)
  ctx.provide('sessions', { get: (target: SessionId) => live.get(target), list: () => [...live.values()] } as never)
  if (options.loader !== undefined) ctx.provide('loader', options.loader as never)
  ctx.on('workspace/session-unload', ({ sessionIds }) => { order.push(`unload:${sessionIds.join(',')}`) })
  ctx.on('workspace/session-deleting', ({ sessionIds }) => { order.push(`clean:${sessionIds.join(',')}`) })
  const deleted: SessionDeletionRequest[] = []
  ctx.on('workspace/session-deleted', (request) => { deleted.push(request) })
  await ctx.plugin(WorkspaceRegistry)
  const state = (): WorkspaceDomainState => pool.media.get('workspace')!.global as WorkspaceDomainState
  return { ctx, pool, registry: ctx.workspaceRegistry, logs, live, owned, order, deleted, state }
}

describe('WorkspaceRegistry.deleteSession', () => {
  it('cleans the Session and its descendants up before it removes their logs and registry entries', async () => {
    const { ctx, registry, logs, order, deleted, state } = await harness([
      header('root'), child('sub', 'root'), child('nested', 'sub'), child('side', 'root', 'side'),
      header('fork', { parentSession: id('root') }), header('other'),
    ])
    await registry.pinSession(id('root'))
    await registry.pinSession(id('fork'))
    await registry.archiveSession(id('other'))
    ctx.on('workspace/session-deleting', (request) => { request.retain('/kept/worktree') })
    const marked: unknown[] = []
    ctx.on('workspace/session-deleting', () => { marked.push(state().deletingSessionIds, registry.isDeletingSession(id('root'))) })

    const result = await registry.deleteSession(id('root'))

    expect(result).toEqual({ retainedDirectories: ['/kept/worktree'] })
    expect(order).toEqual([
      'unload:root,sub,side,nested', 'clean:root,sub,side,nested', 'log:nested', 'log:side', 'log:sub', 'log:root',
    ])
    expect(marked).toEqual([[id('root')], true])
    expect([...logs.keys()]).toEqual(['fork', 'other'])
    expect(registry.list()[0]!.sessionIds).toEqual(['fork', 'other'])
    expect(registry.archivedSessionIds).toEqual(['other'])
    expect(registry.pinnedSessionIds).toEqual(['fork'])
    expect(registry.isDeletingSession(id('root'))).toBe(false)
    expect(state().deletingSessionIds).toBeUndefined()
    expect(deleted).toEqual([{ sessionId: 'root', sessionIds: ['root', 'sub', 'side', 'nested'] }])
  })

  it('refuses running work without a write, and stops it on request', async () => {
    const { ctx, registry, logs, state } = await harness([header('busy'), child('side', 'busy', 'side')])
    const stopped: SessionId[] = []
    let running = true
    ctx.on('workspace/session-activity', async (_request, next) => running ? [{ kind: 'turn' }, ...await next()] : next())
    ctx.on('workspace/session-stop', ({ sessionId }) => { stopped.push(sessionId); running = false })

    const failure = await registry.deleteSession(id('busy')).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(WorkspaceActiveSessionError)
    expect(failure).toMatchObject({ activity: [{ kind: 'turn' }], message: expect.stringContaining('cannot delete') as string })
    expect(state().archivedSessionIds).toEqual([])

    await registry.deleteSession(id('busy'), { stopActivity: true })
    expect(stopped).toEqual(['busy', 'side'])
    expect(logs.size).toBe(0)
  })

  it('refuses an unknown Session and storage that cannot delete', async () => {
    const { registry } = await harness([])
    await expect(registry.deleteSession(id('ghost'))).rejects.toBeInstanceOf(WorkspaceUnknownSessionError)
    const fixed = await harness([header('kept')], { supportsDelete: false })
    await expect(fixed.registry.deleteSession(id('kept'))).rejects.toMatchObject({ reason: 'unsupported' })
    expect(fixed.state().archivedSessionIds).toEqual([])
  })

  it('names the Sessions a deletion would remove without changing anything', async () => {
    const { registry, order, state } = await harness([header('root'), child('sub', 'root'), header('fork', { parentSession: id('root') })])
    expect(await registry.sessionsToDelete(id('root'))).toEqual(['root', 'sub'])
    await expect(registry.sessionsToDelete(id('ghost'))).rejects.toBeInstanceOf(WorkspaceUnknownSessionError)
    expect(order).toEqual([])
    expect(state().archivedSessionIds).toEqual([])
    const fixed = await harness([header('kept')], { supportsDelete: false })
    expect(await fixed.registry.sessionsToDelete(id('kept'))).toBeUndefined()
  })

  it('restores the Session when an owner keeps it open', async () => {
    const held = header('held')
    const { registry, logs, live, owned, order, state } = await harness([held, header('old')], { live: [held] })
    await registry.archiveSession(id('old'))
    await registry.pinSession(id('held'))
    await expect(registry.deleteSession(id('held'))).rejects.toMatchObject({ reason: 'in-use' })
    live.clear()
    owned.add(id('held'))
    const failure = await registry.deleteSession(id('held')).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(WorkspaceSessionDeletionError)
    expect(failure).toMatchObject({ reason: 'in-use', cause: { name: 'SessionAlreadyOwnedError' } })
    expect(order.some(entry => entry.startsWith('clean:'))).toBe(false)
    expect(logs.size).toBe(2)
    expect(state()).toMatchObject({ archivedSessionIds: ['old'], pinnedSessionIds: ['held'], deletingSessionIds: undefined })
  })

  it('checks access to descendants before changing anything', async () => {
    const { registry, logs, order, state } = await harness([header('root'), child('private', 'root')])
    const authorize = vi.fn((ids: readonly SessionId[]) => {
      if (ids.includes(id('private'))) throw new Error('descendant unavailable')
    })
    await expect(registry.deleteSession(id('root'), { authorize })).rejects.toThrow('descendant unavailable')
    expect(authorize).toHaveBeenCalledWith([id('root'), id('private')])
    expect(logs.size).toBe(2)
    expect(order).toEqual([])
    expect(state().archivedSessionIds).toEqual([])
  })

  it('unloads a descendant that appeared while its parent was stopping', async () => {
    const { ctx, registry, logs, order } = await harness([header('root')])
    ctx.on('workspace/session-unload', () => { logs.set(id('late'), child('late', 'root')) })
    await registry.deleteSession(id('root'))
    expect(order).toEqual(['unload:root', 'unload:root,late', 'clean:root,late', 'log:late', 'log:root'])
  })

  it('keeps the marker after a failed cleanup, refuses unarchiving, and finishes on the next request', async () => {
    const { ctx, registry, logs, state } = await harness([header('root')])
    let fail = true
    ctx.on('workspace/session-deleting', () => { if (fail) throw new Error('disk failure') })
    const first = registry.deleteSession(id('root'))
    expect(registry.deleteSession(id('root'))).toBe(first)
    await expect(first).rejects.toThrow()
    expect(logs.size).toBe(1)
    expect(state()).toMatchObject({ archivedSessionIds: ['root'], deletingSessionIds: ['root'] })
    await expect(registry.unarchiveSession(id('root'))).rejects.toMatchObject({ reason: 'deleting' })
    fail = false
    await registry.deleteSession(id('root'))
    expect(logs.size).toBe(0)
    expect(state().archivedSessionIds).toEqual([])
  })

  it.each([
    ['after the composition settles', { await: () => Promise.resolve() }],
    ['when the composition fails', { await: () => Promise.reject(new Error('unrelated plugin')) }],
    ['without a Loader', undefined],
    ['with an unrelated loader service', {}],
  ])('finishes an interrupted deletion at startup %s', async (_name, loader) => {
    const first = await harness([header('root'), header('broken')])
    first.ctx.on('workspace/session-deleting', () => { throw new Error('crash') })
    await expect(first.registry.deleteSession(id('root'))).rejects.toThrow()
    await expect(first.registry.deleteSession(id('broken'))).rejects.toThrow()
    await first.ctx.fiber.dispose()

    const second = await harness([header('root'), header('broken')], { pool: first.pool, loader })
    second.ctx.on('workspace/session-deleting', ({ sessionId }) => { if (sessionId === 'root') throw new Error('still failing') })
    await vi.waitFor(() => { expect(second.deleted.map(entry => entry.sessionId)).toEqual(['broken']) })
    expect(second.state().deletingSessionIds).toEqual(['root'])
  })

  it('keeps the marker for the next startup when the registry stops before cleanup', async () => {
    const root = header('root')
    const { ctx, registry, logs, state } = await harness([root])
    const unloading = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    ctx.on('workspace/session-unload', async () => { unloading.resolve(undefined); await release.promise }, { global: true })
    const deletion = registry.deleteSession(id('root'))
    const outcome = deletion.catch((error: unknown) => error)
    await unloading.promise
    const disposal = ctx.fiber.dispose()
    release.resolve(undefined)
    expect(await outcome).toBeInstanceOf(Error)
    await disposal
    expect(logs.size).toBe(1)
    expect(state().deletingSessionIds).toEqual(['root'])
  })

  it('forgets a Session whose log an interrupted deletion already removed', async () => {
    const first = await harness([header('root')])
    first.ctx.on('workspace/session-deleting', () => { throw new Error('crash') })
    await expect(first.registry.deleteSession(id('root'))).rejects.toThrow()
    await first.ctx.fiber.dispose()
    const second = await harness([], { pool: first.pool })
    await vi.waitFor(() => { expect(second.deleted).toEqual([{ sessionId: 'root', sessionIds: ['root'] }]) })
    expect(second.state()).toMatchObject({ archivedSessionIds: [], deletingSessionIds: undefined })
  })

  it('leaves an interrupted deletion to the next startup when the registry stops before the composition settles', async () => {
    const first = await harness([header('root')])
    first.ctx.on('workspace/session-deleting', () => { throw new Error('crash') })
    await expect(first.registry.deleteSession(id('root'))).rejects.toThrow()
    await first.ctx.fiber.dispose()
    const settled = Promise.withResolvers<undefined>()
    const second = await harness([header('root')], { pool: first.pool, loader: { await: () => settled.promise } })
    await second.ctx.fiber.dispose()
    settled.resolve(undefined)
    await settled.promise
    expect(second.order).toEqual([])
    expect(second.state().deletingSessionIds).toEqual(['root'])
  })
})

/** Deletion of one stored Session from the JSONL backend. */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import type { SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import * as JsonlSessionPersistence from '../src/index.ts'
import { generationLogPath, logPath, sessionDir } from '../src/format.ts'
import { meta, oneTurnLog } from '../../session-persistence/tests/contract.ts'

let root: string
let contexts: Context[]

async function mount(): Promise<SessionPersistence> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(JsonlSessionPersistence, { root, compression: 'none' })
  return ctx.sessionPersistence
}

async function store(persistence: SessionPersistence, header: SessionHeader): Promise<void> {
  const handle = await persistence.create(header)
  await handle.append(oneTurnLog())
  await handle.close()
}

beforeEach(async () => {
  contexts = []
  root = await mkdtemp(join(tmpdir(), 'dsh-jsonl-delete-'))
})

afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  await rm(root, { recursive: true, force: true })
})

describe('JsonlSessionPersistence.delete', () => {
  it('removes the Session directory with every generation and leaves other Sessions readable', async () => {
    const persistence = await mount()
    const removed = meta('removed')
    const kept = meta('kept')
    await store(persistence, removed)
    await store(persistence, kept)
    const directory = sessionDir(root, removed.cwd, removed.id)
    const current = await readFile(logPath(root, removed.cwd, removed.id, 'none'))
    await writeFile(generationLogPath(root, removed.cwd, removed.id, 1, 'none'), current)
    await writeFile(generationLogPath(root, removed.cwd, removed.id, 0, 'none'), current)

    expect(persistence.supportsDelete).toBe(true)
    await expect(persistence.delete(removed.id)).resolves.toBe(true)

    expect(await readdir(dirname(directory))).toEqual(['kept'])
    expect(await persistence.stat(removed.id)).toBeUndefined()
    expect((await persistence.list()).map(snapshot => snapshot.header.id)).toEqual([kept.id])
    await expect(persistence.open(removed.id, 'write')).rejects.toMatchObject({ name: 'SessionPersistenceNotFoundError' })
  })

  it('reports an absent Session and releases the id for a new one', async () => {
    const persistence = await mount()
    const header = meta('again')
    await expect(persistence.delete(header.id)).resolves.toBe(false)
    await store(persistence, header)
    await expect(persistence.delete(header.id)).resolves.toBe(true)
    await expect(persistence.delete(header.id)).resolves.toBe(false)
    await store(persistence, header)
    expect((await persistence.stat(header.id))?.header.id).toBe(header.id)
  })

  it('refuses a Session that a write handle owns, here or in another backend instance', async () => {
    const persistence = await mount()
    const other = await mount()
    const header = meta('owned')
    await store(persistence, header)
    const handle = await persistence.open(header.id, 'write')
    await expect(persistence.delete(header.id)).rejects.toMatchObject({ name: 'SessionAlreadyOwnedError' })
    await expect(other.delete(header.id)).rejects.toMatchObject({ name: 'SessionAlreadyOwnedError' })
    const closing = handle.close()
    await expect(persistence.delete(header.id)).resolves.toBe(true)
    await closing
  })

  it('finishes the requested work under write ownership before it removes the log', async () => {
    const persistence = await mount()
    const other = await mount()
    const header = meta('cleaned')
    await store(persistence, header)

    const refused = new Error('cleanup failed')
    await expect(persistence.delete(header.id, { beforeRemove: () => Promise.reject(refused) })).rejects.toBe(refused)
    expect(await persistence.stat(header.id)).toBeDefined()

    let observed = 0
    await persistence.delete(header.id, {
      beforeRemove: async () => {
        await expect(other.open(header.id, 'write')).rejects.toMatchObject({ name: 'SessionAlreadyOwnedError' })
        const handle = await persistence.open(header.id, 'read')
        observed = (await handle.read()).events.length
        await handle.close()
      },
    })
    expect(observed).toBe(oneTurnLog().length)
    expect(await persistence.stat(header.id)).toBeUndefined()

    let ran = false
    await expect(persistence.delete(header.id, { beforeRemove: () => { ran = true; return Promise.resolve() } })).resolves.toBe(false)
    expect(ran).toBe(true)
  })
})

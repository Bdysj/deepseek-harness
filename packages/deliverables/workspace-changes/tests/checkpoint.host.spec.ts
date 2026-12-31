import { it, expect, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, statSync, unlinkSync, existsSync, linkSync, rmSync, renameSync, mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { historyWorker } from '../src/history-worker.ts'
import type { HistoryRequest, HistoryResult } from '../src/history.ts'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const clean of cleanups.splice(0)) await clean()
})
function bench() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-checkpoint-'))
  const file = join(root, 'test.ts')
  const start = () => new Worker('const __name=(f)=>f;(' + historyWorker.toString() + ')()', {
    eval: true, workerData: { directory: join(root, 'history'), limit: 8192, budget: 2e6 }, execArgv: [],
  })
  let worker = start()
  cleanups.push(async () => {
    await worker.terminate()
    rmSync(root, { recursive: true, force: true })
  })
  const run = async (op: HistoryRequest['op'], options: Partial<HistoryRequest> = {}): Promise<HistoryResult> => {
    worker.postMessage({ id: 1, request: { root, file, op, session: 'parent', seq: 3, actor: 'agent', call: 'write', ...options } })
    const [reply] = await once(worker, 'message')
    if (reply.error) throw Error(reply.error)
    return reply.value
  }
  const write = async (seq: number, data: string | null, session = 'parent', actor = 'agent') => {
    const ticket = String(seq)
    await run('begin', { seq, ticket, session, actor })
    if (data === null) unlinkSync(file)
    else writeFileSync(file, data)
    const info = data === null ? undefined : statSync(file, { bigint: true })
    const version = info ? [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') : '-'
    await run('finish', { seq, session, actor, ticket, version })
  }
  return { file, run, write, restart: async () => { await worker.terminate(); worker = start() } }
}

it('keeps shared byte versions across forks, process restart and undo', async () => {
  const { file, run, write, restart } = bench()
  const original = '\uFEFFfirst\r\n'
  writeFileSync(file, original)
  for (let i = 3; i < 30; ++i) await write(i, original + String(i))
  await restart()
  const plan = await run('preview')
  expect(plan.files).toHaveLength(1)
  await run('apply', { revision: plan.revision, mode: 'restore', child: 'alternate' })
  expect(readFileSync(file, 'utf8')).toBe(original)
  const undo = await run('preview', { mode: 'undo' })
  await run('apply', { revision: undo.revision, mode: 'undo' })
  expect(readFileSync(file, 'utf8')).toBe(original + '29')
  const next = await run('preview', { session: 'alternate', mode: 'switch' })
  await run('apply', { session: 'alternate', mode: 'switch', revision: next.revision })
  expect(readFileSync(file, 'utf8')).toBe(original)
})

it('refuses manual edits between agent writes and another session writing the same file', async () => {
  const { file, run, write } = bench()
  await write(4, 'alpha')
  writeFileSync(file, 'manual')
  await write(6, 'beta')
  const plan = await run('preview')
  expect(plan.files[0]?.conflict).toBe(true)
  await expect(run('apply', { revision: plan.revision, mode: 'restore' })).rejects.toThrow()
  await write(7, 'other', 'other')
  expect((await run('preview')).files[0]?.conflict).toBe(true)
  expect(readFileSync(file, 'utf8')).toBe('other')
})

it('refuses an edit after preview, a user deletion and a hard link', async () => {
  const { file, run, write } = bench()
  await write(4, 'alpha')
  const plan = await run('preview')
  writeFileSync(file, 'manual')
  await expect(run('apply', { revision: plan.revision, mode: 'restore' })).rejects.toThrow()
  expect(readFileSync(file, 'utf8')).toBe('manual')
  linkSync(file, file + '.link')
  expect((await run('preview')).files[0]?.conflict).toBe(true)
  unlinkSync(file)
  expect((await run('preview')).files[0]?.conflict).toBe(true)
  expect(existsSync(file)).toBe(false)
})

it('omits net zero scratch writes and retains new declared deliverables', async () => {
  const { file, run, write } = bench()
  await write(5, 'temporary')
  await write(6, null)
  expect((await run('preview')).files).toEqual([])
  await write(7, 'final report')
  expect((await run('preview', { deliveries: [file] })).files).toEqual([])
  await run('protect', { deliveries: [file] })
  expect((await run('preview')).files).toEqual([])
  await run('delete')
  expect(readFileSync(file, 'utf8')).toBe('final report')
})

it('restores a deleted file and retains its independent child after deleting the source session', async () => {
  const { file, run, write } = bench()
  writeFileSync(file, 'base')
  await write(3, 'first')
  await write(5, null)
  const { revision } = await run('preview', { seq: 4 })
  await run('apply', { revision, mode: 'restore', seq: 4, child: 'fork' })
  await run('delete')
  expect(readFileSync(file, 'utf8')).toBe('first')
  expect((await run('preview', { session: 'fork' })).files[0]?.conflict).toBe(false)
})

it('anchors retained files before the new prompt and rejects a changed session cursor', async () => {
  const { file, run, write } = bench()
  await write(7, 'retained')
  const { revision } = await run('preview', { cursor: 10 })
  await expect(run('apply', { revision, cursor: 11, mode: 'restore', child: 'stale' })).rejects.toThrow('stale plan')
  await run('apply', { revision, cursor: 10, mode: 'keep', child: 'retained' })
  expect((await run('preview', { session: 'retained' })).files).toEqual([])
  await write(8, 'on new branch', 'retained')
  const plan = await run('preview', { session: 'retained' })
  const detail = await run('detail', { session: 'retained', revision: plan.revision, index: 0 })
  expect(detail.files[0]?.diff).toContain('+ retained')
  await run('apply', { session: 'retained', mode: 'restore', revision: plan.revision, child: 'again' })
  expect(readFileSync(file, 'utf8')).toBe('retained')
})

it('protects user-created content even if the agent writes again after an unrecorded action', async () => {
  const { file, run, write } = bench()
  await write(4, 'first')
  await run('gap', { seq: 5 })
  writeFileSync(file, 'human note')
  await write(6, 'second')
  expect(await run('preview')).toMatchObject({ partial: true, files: [{ conflict: true }] })
  const plan = await run('preview', { seq: 6 })
  await run('apply', { seq: 6, revision: plan.revision, mode: 'restore', child: 'later' })
  expect(readFileSync(file, 'utf8')).toBe('human note')
  writeFileSync(file, 'newer user edit')
  const undo = await run('preview', { mode: 'undo' })
  expect(undo.files[0]?.conflict).toBe(true)
  await expect(run('apply', { mode: 'undo', revision: undo.revision })).rejects.toThrow('conflict')
  expect(readFileSync(file, 'utf8')).toBe('newer user edit')
})

it('keeps an oversized file and a binary intact when capture is unavailable', async () => {
  const { file, run, write } = bench()
  writeFileSync(file, Buffer.alloc(9000, 65))
  await write(4, 'model')
  expect(await run('preview')).toMatchObject({ partial: true, files: [] })
  await write(5, 'a\0b')
  expect(await run('preview')).toMatchObject({ partial: true, files: [] })
  expect(readFileSync(file, 'utf8')).toBe('a\0b')
})

it('keeps a user replacement with identical bytes between agent edits', async () => {
  const { file, run, write } = bench()
  await write(5, 'same bytes')
  renameSync(file, file + '.old')
  writeFileSync(file, 'same bytes')
  await write(6, 'agent work')
  expect((await run('preview')).files[0]?.conflict).toBe(true)
  const latest = await run('preview', { seq: 6 })
  await run('apply', { seq: 6, revision: latest.revision, child: 'later', mode: 'restore' })
  expect(readFileSync(file, 'utf8')).toBe('same bytes')
})

it('refuses a directory junction in the recorded path', async () => {
  const { file, run } = bench()
  const folder = file + '.folder'
  mkdirSync(folder)
  symlinkSync(folder, file + '.link', 'junction')
  const linked = join(file + '.link', 'owned.ts')
  writeFileSync(linked, 'unchanged')
  expect((await run('begin', { file: linked, ticket: 'unsafe' })).partial).toBe(true)
  expect((await run('preview')).files).toEqual([])
  expect(readFileSync(linked, 'utf8')).toBe('unchanged')
})

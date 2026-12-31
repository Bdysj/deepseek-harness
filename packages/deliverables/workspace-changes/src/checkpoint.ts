/** Track only local file-tool writes and active tasks. The worker owns SQLite and byte processing. */
import { Worker } from 'node:worker_threads'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { FsTarget } from '@deepseek-ai/dsh-fs'
import type { History, HistoryRequest, HistoryResult } from './history.ts'
import { historyWorker } from './history-worker.ts'

/** Start storage on first use and retire it with the plugin.
 * @param ctx - Session and filesystem event source.
 * @param directory - Private checkpoint directory.
 * @param limit - Maximum tracked bytes per file.
 * @param budget - SQLite storage budget.
 * @returns History access and file observation bindings.
 */
export function checkpoints(ctx: Context, directory: string, limit: number, budget: number): {
  history: History
  before: (target: FsTarget, actor: object | undefined, version?: string) => Promise<void>
} {
  let worker: Worker | undefined
  let nextId = 0
  let disabled = false
  const pending = new Map<number, { resolve: (result: HistoryResult) => void; reject: (error: Error) => void }>()
  function fail(error: Error) {
    disabled = true
    for (const item of pending.values()) item.reject(error)
    pending.clear()
  }
  const run = (request: HistoryRequest): Promise<HistoryResult> => new Promise((accept, reject) => {
    if (disabled) return reject(new Error('history unavailable'))
    if (!worker) {
      const source = 'const __name=(fn)=>fn;(' + historyWorker.toString() + ')()'
      worker = new Worker(source, { eval: true, workerData: { directory, limit, budget }, execArgv: [] })
      worker.on('error', fail)
      worker.on('exit', () => { fail(new Error('history closed')) })
      worker.on('message', (reply: { id: number; value: HistoryResult; error?: string }) => {
        const item = pending.get(reply.id)
        pending.delete(reply.id)
        if (reply.error) item?.reject(new Error(reply.error))
        else item?.resolve(reply.value)
      })
    }
    const id = ++nextId
    pending.set(id, { resolve: accept, reject })
    worker.postMessage({ id, request })
  })
  const report = (error: unknown) => { ctx.logger.warn('Checkpoint storage unavailable', error) }
  const active = new Map<string, { root: string; owner: string; session: Session; seq: number }>()
  const lineage = new Map<string, { owner: string; root: string; seq: number }>()
  const actors = new WeakMap<object, { info: HistoryRequest; tickets: Map<string, string> }>()
  const keyOf = (root: string) => process.platform === 'win32' ? resolve(root).toLowerCase() : resolve(root)
  const overlaps = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
  const locks = new Set<string>()
  const locked = (key: string) => Array.from(locks).some(other => overlaps(other, key))
  const history: History = {
    run, busy: root => Array.from(active.values()).some(item => overlaps(keyOf(item.root), keyOf(root))),
    protect(id, deliveries) {
      const item = active.get(id)
      if (item) void run({ op: 'protect', session: item.owner, root: item.root, seq: item.seq, deliveries }).catch(report)
    },
    async remove(id) {
      if (worker || existsSync(join(directory, 'history.sqlite'))) {
        await run({ op: 'delete', session: id, root: '', seq: 0 })
      }
    },
    lock(root) {
      const key = keyOf(root)
      if (locked(key) || history.busy(key)) throw Error('busy')
      locks.add(key)
      let held = true
      return () => {
        if (held) locks.delete(key)
        held = false
      }
    },
  }
  ctx.effect(() => async () => {
    if (worker && !disabled) {
      await run({ op: 'close', session: '', root: '', seq: 0 }).catch(report)
      await worker.terminate()
    }
  })
  ctx.on('session/disposed', (session) => {
    active.delete(session.id)
    lineage.delete(session.id)
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') {
      const item = active.get(session.id)
      if (item) lineage.set(session.id, { root: item.root, owner: item.owner, seq: item.owner === session.id ? session.seq : item.seq })
      active.delete(session.id)
      return
    }
    if (event.type === 'workspace-root/change') {
      const item = active.get(session.id)
      if (item) item.root = resolve(event.data.cwd)
      return
    }
    if (event.type !== 'turn/start') return
    const parent = session.header.origin === 'subagent' && session.header.parentSession
    const live = parent ? active.get(parent) : undefined
    const ancestor = live ?? (parent ? lineage.get(parent) : undefined)
    const cwd = ancestor?.root ?? ctx.get('workingDirectory')?.get(session) ?? session.header.cwd
    if (!cwd) return
    active.set(session.id, {
      session, root: resolve(cwd), owner: ancestor?.owner ?? session.id,
      seq: live && live.owner === live.session.id ? live.session.seq : ancestor?.seq ?? session.seq,
    })
  })
  ctx.on('tools/pre-execute', async (exec, next) => {
    const agent = exec.agent
    const item = agent && active.get(agent.session.id)
    if (item && agent) {
      if (locks.size && locked(keyOf(item.root))) throw Error('Workspace restoration in progress')
      const info: HistoryRequest = {
        session: item.owner, actor: item.session.id, seq: item.owner === item.session.id ? item.session.seq : item.seq,
        op: 'gap', root: item.root, call: exec.callId,
      }
      if (exec.host || /^(pwsh|bash|shell|exec_command|deepshit_computer_use|cua_run_code|run_code)$/u.test(exec.name)) {
        void run(info).catch(report)
      }
      if (!exec.host) actors.set(exec, { info, tickets: new Map() })
    }
    return next()
  })
  ctx.on('fs/observed', (target, observation, actor) => {
    const state = actor && actors.get(actor)
    if (!state?.tickets.size) return
    const file = ctx.fs.processPath(target)
    const ticket = state.tickets.get(file)
    if (!ticket) return
    state.tickets.delete(file)
    const version = observation.kind === 'absent' ? '-' : observation.version
    void run({ ...state.info, op: 'finish', ticket, file, version }).catch(report)
  })
  const before = async (target: FsTarget, actor: object | undefined, version?: string) => {
    const state = actor && actors.get(actor)
    if (!state) return
    const file = ctx.fs.processPath(target)
    const scratch = ctx.get('sessionScratch') as { directoryOf(id: SessionId): string } | undefined
    if (scratch && resolve(file).startsWith(resolve(scratch.directoryOf(state.info.actor as SessionId)) + sep)) return
    if (state.tickets.has(file)) return
    const ticket = randomUUID()
    state.tickets.set(file, ticket)
    await run({ ...state.info, op: 'begin', ticket, file, ...version === undefined ? {} : { version } }).catch(report)
  }
  return { history, before }
}

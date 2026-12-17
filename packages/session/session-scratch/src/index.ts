/**
 * One private directory per Session for files that are only a means to its result: helper scripts, working
 * images, converted copies, logs. The directory is outside every project, so deleting a Session can delete it
 * without reading or judging the user's own files.
 * @module @deepseek-ai/dsh-session-scratch
 */

import { createHash } from 'node:crypto'
import { lstat, mkdir, opendir, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-fs'
import { dshPath, expandHomePath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-workspace'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Private per-Session directories for intermediate files. */
    sessionScratch: SessionScratchService
  }
}

/** Plugin configuration. */
export interface Config {
  /** Directory that holds one subdirectory per Session; omitted uses `cache/session-scratch` under the Harness home. */
  root?: string
}

/** Validates {@link Config}. */
export const Config: z<Config> = z.object({
  root: z.string(),
})

/** What the scratch directories of some Sessions hold. */
export interface ScratchUsage {
  /** Number of entries that are not directories. */
  readonly files: number
  /** Their total size in bytes. */
  readonly bytes: number
}

/** One live Session's directory as tools address it, and its sandbox registration. */
interface Grant {
  readonly path: string
  readonly dispose: () => void
}

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

/**
 * Creates each Session's directory when its Agent is created, makes it writable under the sandbox, names it
 * in the runtime context, and removes it when the Workspace registry deletes the Session.
 */
export class SessionScratchService extends Service {
  static inject = ['fs', 'sandboxPolicy', 'systemPrompt', 'workingDirectory']

  static Config: z<Config> = Config

  private root: string
  private readonly grants = new Map<Session, Grant>()
  private readonly warned = new WeakSet<Session>()

  constructor(ctx: Context, config: Config) {
    super(ctx, 'sessionScratch')
    this.root = config.root === undefined ? dshPath('cache', 'session-scratch') : resolve(expandHomePath(config.root))
  }

  protected async [Service.init](): Promise<void> {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    // The sandbox refuses a writable directory that is reached through a symlink.
    this.root = await realpath(this.root)
    const ctx = this.ctx
    ctx.systemPrompt.context({
      name: 'session-scratch:directory',
      order: ctx.systemPrompt.getContextOrder('SESSION_SCRATCH'),
      interpolate: false,
      text: ({ agent }) => agent === undefined ? '' : this.guidance(agent),
    })
    // The context text is read before assembly listeners run, so the directory exists from the Agent's creation.
    ctx.on('agent/created', async ({ agent }) => {
      await this.prepare(agent.session)
      return undefined
    })
    // Again before every request, because a command may have removed the directory and the sandbox refuses a missing one.
    ctx.on('system-prompt/assemble', async (_assembly, { agent }, next) => {
      if (agent !== undefined) await this.prepare(agent.session)
      return next()
    }, { prepend: true })
    ctx.on('agent/disposed', ({ agent }) => { this.release(agent.session) })
    ctx.on('workspace/session-deleting', async (request) => {
      for (const sessionId of request.sessionIds) await this.remove(sessionId, (directory) => { request.retain(directory) })
    })
  }

  /**
   * The directory of one Session, whether or not it exists. It depends only on the configured root and the id.
   * @param sessionId - Session that owns the directory.
   * @returns the absolute host path.
   */
  directoryOf(sessionId: SessionId): string {
    return join(this.root, `session-${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}`)
  }

  /**
   * Count what the directories of some Sessions hold, without following symlinks. Entries removed during the count are skipped.
   * @param sessionIds - Sessions to count; one without a directory counts as empty.
   * @param signal - cancellation of the directory walk.
   * @returns the number and total size of the files.
   */
  async measure(sessionIds: readonly SessionId[], signal: AbortSignal): Promise<ScratchUsage> {
    let files = 0
    let bytes = 0
    const pending = sessionIds.map(sessionId => this.directoryOf(sessionId))
    for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
      try {
        signal.throwIfAborted()
        if (!(await lstat(directory)).isDirectory()) continue
        for await (const entry of await opendir(directory)) {
          signal.throwIfAborted()
          const path = join(directory, entry.name)
          if (entry.isDirectory()) {
            pending.push(path)
            continue
          }
          bytes += (await lstat(path)).size
          files++
        }
      } catch (error: unknown) {
        if (!missing(error)) throw error
      }
    }
    return { files, bytes }
  }

  /** Create the directory and register it with the sandbox; a failure leaves the Session without one and is logged once. */
  private async prepare(session: Session): Promise<void> {
    const directory = this.directoryOf(session.id)
    try {
      await mkdir(directory, { recursive: true, mode: 0o700 })
      if (this.grants.has(session)) return
      // Undefined when file tools work on another machine, where this directory does not exist.
      const path = this.ctx.fs.processPathFromHostPath(directory)
      if (path === undefined) return
      this.grants.set(session, { path, dispose: this.ctx.sandboxPolicy.registerWritableRoot(session, path) })
    } catch (error: unknown) {
      this.release(session)
      if (this.warned.has(session)) return
      this.warned.add(session)
      this.ctx.logger.warn(`session-scratch: Session '${session.id}' has no scratch directory: ${String(error)}`)
    }
  }

  private release(session: Session): void {
    this.grants.get(session)?.dispose()
    this.grants.delete(session)
  }

  /** The runtime-context text, empty while the Session has no directory or its commands run on another host. */
  private guidance(agent: Agent): string {
    const grant = this.grants.get(agent.session)
    if (grant === undefined || this.ctx.workingDirectory.host(agent.session) !== undefined) return ''
    return `Scratch directory of this Session: ${JSON.stringify(grant.path)}. `
      + 'Put files that are only a means to the result there, such as helper scripts, images you work from, converted copies, and logs. '
      + 'Write to the user\'s folder only files that belong to the result, including anything the user asks to keep. '
      + 'Deleting the Session deletes the scratch directory, so copy what the user needs out of it before you finish.'
  }

  /** Remove one directory; a directory that cannot be removed is reported to the user instead of failing the deletion. */
  private async remove(sessionId: SessionId, retain: (directory: string) => void): Promise<void> {
    const directory = this.directoryOf(sessionId)
    try {
      // A command that is still exiting may write once more; the retries cover it.
      await rm(directory, { recursive: true, force: true, maxRetries: 5 })
    } catch (error: unknown) {
      this.ctx.logger.warn(`session-scratch: removing ${JSON.stringify(directory)} failed: ${String(error)}`)
      retain(directory)
    }
  }
}

export default SessionScratchService

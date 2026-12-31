/** Authenticated, local checkpoint previews and message forks. Paths never come from the request. */
import { randomUUID } from 'node:crypto'
import type {} from '@deepseek-ai/dsh-workspace'
import type { Context } from '@deepseek-ai/cordis'
import { SessionLogOffset, type SessionId } from '@deepseek-ai/dsh-session'
import type { PromptContentPart, SessionRequestId } from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-workspace-changes/types'

const reminder = '[Workspace state: files may differ from the inherited checkpoints. Read current files before editing.]'
const failure = (reason: string, status = 409) => Response.json({ reason }, { status })

/** Register history access alongside authenticated workspace changes.
 * @param ctx - Host with local file history and Session commands.
 */
export function registerBranches(ctx: Context): void {
  const history = ctx.workspaceChanges.history
  if (!history) return
  const checkpoints = history
  ctx.on('session/event', (session, event) => {
    if (event.type === 'deliverables/presented') checkpoints.protect(session.id, event.data.files.map(file => file.path))
  })
  ctx.on('workspace/session-deleted', ({ sessionIds }) => {
    for (const id of sessionIds) void checkpoints.remove(id).catch((error: unknown) => {
      ctx.logger.warn('Could not retire checkpoint references', error)
    })
  })
  async function handle(request: Request): Promise<Response> {
    if (!request.headers.get('content-type')?.startsWith('application/json')
      || request.headers.get('x-dsh-branch') !== '1' || request.headers.get('sec-fetch-site') === 'cross-site') return failure('invalid', 403)
    const body = await request.text()
    if (body.length > 500000) return failure('invalid')
    const input: unknown = JSON.parse(body)
    if (!input || typeof input !== 'object') return failure('invalid')
    const { session, message, action, mode, text, revision, index } = input as Record<string, unknown>
    if (typeof session !== 'string' || typeof message !== 'string'
      || (action !== 'preview' && action !== 'detail' && action !== 'apply')
      || (mode !== 'keep' && mode !== 'restore' && mode !== 'switch' && mode !== 'undo')) return failure('invalid')
    const id = session as SessionId
    using source = await ctx.sessionQuery.observeSession(id)
    const root = (await ctx.workspaceFiles.scopeOf(id, request.signal))?.workspaceRoot
    const cursor = source.cursor
    if (!root || source.header.origin === 'subagent' || source.header.origin === 'side') return failure('unsupported')
    const events = await source.data.readEvents(SessionLogOffset(0), source.persistedEventCount ?? SessionLogOffset(source.cursor + 1))
    const target = events.find(e => e.type === 'user/message' && e.data.id === message && e.data.source.kind === 'user')
    if (target?.type !== 'user/message') return failure('unsupported')
    const content = target.data.content
    const last = content.at(-1)
    const parts = source.header.origin === 'rewind' && content.length > 1 && last?.type === 'text' && last.text === reminder
      ? content.slice(0, -1) : content
    const original = parts.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
    const supported = content.every(block => block.type === 'text' || block.type === 'image')
    const deliveries = events.flatMap(event => event.type === 'deliverables/presented' ? event.data.files.map(f => f.path) : [])
    const command = { session, root, seq: target.seq, mode, message, deliveries, cursor } as const
    const busy = () => checkpoints.busy(root) || ctx.agents.get(id)?.status === 'running'
    if (action !== 'apply') {
      const result = await checkpoints.run({ ...command, op: action, ...typeof revision === 'string' && { revision },
        ...typeof index === 'number' && Number.isSafeInteger(index) && { index } })
      const legacy = events.slice(target.seq).some(e => e.type === 'tool/call'
        && /^(edit|write|apply_patch|bash|pwsh|shell|deepshit_computer_use|str_replace_editor)$/u.test(e.data.name))
        && !result.branches.length
      return Response.json({ ...result, partial: result.partial || legacy, busy: busy(), text: original, supported,
        images: content.filter(b => b.type === 'image').length }, { headers: { 'cache-control': 'no-store' } })
    }
    if (busy() || typeof revision !== 'string') return failure('busy')
    const release = checkpoints.lock(root)
    let child: SessionId | undefined
    try {
      const plan = await checkpoints.run({ ...command, op: 'preview' })
      if (plan.revision !== revision || (mode !== 'keep' && plan.files.some(item => item.conflict))) return failure('conflict')
      if (mode === 'switch' || mode === 'undo') {
        if (!plan.branches.includes(session)) return failure('unsupported')
        await checkpoints.run({ ...command, op: 'apply', revision })
        return Response.json({ updated: true })
      }
      if (!supported || typeof text !== 'string' || !text.trim()) return failure('unsupported')
      const blocks: PromptContentPart[] = [{ type: 'text', text }]
      for (const block of content) {
        if (block.type !== 'image') continue
        const image = await ctx.sessionController.attachment({ sessionId: id, attachment: block.attachment })
        blocks.push({ type: 'image', mediaType: image.attachment.mediaType, data: image.data })
      }
      const first = !events.slice(0, target.seq).some(e => e.type === 'turn/end' || e.type === 'step/end')
      const start = events.slice(0, target.seq).findLast(e => e.type === 'turn/start')
      const prefix = start && events.slice(0, start.seq).findLast(e => e.type !== 'agent/inbox/spliced')
      request.signal.throwIfAborted()
      const created = await ctx.sessionController.forkSession(id, (observed) => {
        if (observed.cursor !== cursor || busy()) throw Error('busy')
        return {
          cut: first && prefix ? { kind: 'exact', seq: prefix.seq } : { kind: 'message-before', messageId: target.data.id },
          meta: { origin: 'rewind', parentSession: id },
        }
      })
      child = created.sessionId
      if (busy()) return failure('incomplete')
      request.signal.throwIfAborted()
      await checkpoints.run({ ...command, op: 'apply', revision, child })
      release()
      if (plan.partial || (mode === 'keep' && plan.files.length)) {
        blocks.push({ type: 'text', text: reminder })
      }
      await ctx.sessionController.prompt({
        sessionId: child, requestId: randomUUID() as SessionRequestId, mode: 'queue', content: blocks,
      }, request.signal)
      return Response.json({ child })
    } catch (error) {
      ctx.logger.warn('Branch request could not complete', error)
      return failure(child ? 'incomplete' : 'failed')
    } finally { release() }
  }
  ctx.connection.fetch.register({
    path: '/api/changes.branch', methods: ['POST'], requestBody: 'buffered',
    fetch: request => handle(request).catch((error: unknown) => {
      ctx.logger.warn('Branch preview unavailable', error)
      return failure(error instanceof Error && error.message === 'interrupted' ? 'interrupted' : 'failed')
    }),
  })
}

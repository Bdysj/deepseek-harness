import { fstat, read } from 'node:fs'
import { promisify } from 'node:util'
import { ExportSourceError, openExportArchive } from './archive.ts'
import type { ExportArchive } from './archive.ts'

type Row = Record<string, unknown>
type TextMessage = { role: 'USER' | 'ASSISTANT'; content: string; time: string }
type Conversation = { title: string; messages: TextMessage[] }
function object(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
}

function timestamp(value: unknown, fallback: string) {
  const ms = typeof value === 'number' ? (value < 1e11 ? value * 1000 : value)
    : typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(ms) && ms >= 0 && ms < 253402300800000 ? new Date(ms).toISOString() : fallback
}

function content(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  const blocks = Array.isArray(value) ? value : object(value).parts
  if (!Array.isArray(blocks)) return ''
  return blocks.flatMap((block) => {
    if (typeof block === 'string') return [block]
    const part = object(block)
    return (!part.type || ['text', 'input_text', 'output_text'].includes(String(part.type))) && typeof part.text === 'string'
      ? [part.text] : []
  }).join('\n').trim()
}

// ChatGPT exports contain siblings. Only the ancestry of the selected answer belongs to this chat.
function branch(row: Row): unknown[] {
  const map = object(row.mapping)
  let key = row.current_node
  const seen = new Set<string>()
  const path: unknown[] = []
  while (typeof key === 'string' && Object.hasOwn(map, key)) {
    if (seen.has(key)) return []
    seen.add(key)
    const node = object(map[key])
    path.push(node.message)
    key = node.parent
  }
  return path.reverse()
}

function conversation(root: Row, list: unknown[], fallback: string): Conversation[] {
  const messages: TextMessage[] = []
  const codex = list.some(item => object(item).type === 'response_item' && object(object(item).payload).type === 'message')
  let time = timestamp(root.created_at ?? root.create_time, fallback)
  for (const raw of list) {
    const row = object(raw)
    if (codex && row.type !== 'response_item') continue
    const body = row.type === 'response_item' || row.type === 'event_msg' ? object(row.payload)
      : typeof row.message === 'object' ? object(row.message) : row
    if (codex && body.type !== 'message') continue
    const source = String(body.role ?? object(body.author).role ?? body.sender ?? body.type ?? row.type).toLowerCase()
    const role = ['human', 'user', 'user_message', 'user_input', 'prompt'].includes(source) ? 'USER'
      : ['assistant', 'bot', 'model', 'ai', 'agent', 'agent_message', 'assistant_response', 'response'].includes(source) ? 'ASSISTANT' : null
    if (!role || row.isMeta === true || row.isSidechain === true) continue
    const text = content(body.content ?? body.text ?? body.message ?? body.parts ?? body.value)
    if (!text || (role === 'USER' && /^(?:<environment_context>|<permissions instructions>|# AGENTS\.md instructions|<local-command-)/u.test(text))) continue
    time = timestamp(row.timestamp ?? body.created_at ?? body.create_time ?? row.createdAt, time)
    const last = messages.at(-1)
    if (!last && role === 'ASSISTANT') continue
    if (last?.role === 'ASSISTANT' && role === 'ASSISTANT') last.content += '\n\n' + text
    else messages.push({ role, content: text, time })
  }
  const title = root.title ?? root.name ?? root.chatTitle
  return messages.length ? [{ title: typeof title === 'string' && title.trim() ? title : messages[0]?.content.slice(0, 72) ?? '', messages }] : []
}

const speaker =
  /^(?:#{1,6}\s+|\*\*)?(User|Human|Assistant|Claude|Codex|Gemini|Antigravity|Kiro|Cascade|Windsurf|用户|助手)(?:\*\*)?\s*[:：]?(?:\*\*)?\s*$/iu

function markdown(input: string): Row[] {
  const messages: Row[] = []
  let lines: string[] = []
  let role = ''
  let fence = ''
  for (const line of input.split(/\r?\n/u)) {
    const code = /^\s*(```+|~~~+)/u.exec(line)?.[1]
    if (code) fence = fence ? (code.startsWith(fence) ? '' : fence) : code
    const heading = !fence && speaker.exec(line)
    if (heading) {
      if (role) messages.push({ role, content: lines.join('\n') })
      role = /^(user|human|用户)$/iu.test(heading[1] ?? '') ? 'user' : 'assistant'
      lines = []
    } else lines.push(line)
  }
  if (role) messages.push({ role, content: lines.join('\n') })
  return messages
}

/** Normalize only visible dialogue from a structured export or a role-labelled transcript.
 * @param input - UTF-8 text selected by the user.
 * @param fallback - Timestamp for untimed exports.
 * @returns Independent conversations without tool calls, system instructions or private reasoning.
 */
export function parseTranscript(input: string, fallback: string): Conversation[] {
  const text = input.trim()
  if (!text.startsWith('{') && !text.startsWith('[')) return conversation({}, markdown(text), fallback)
  let value: unknown
  try { value = JSON.parse(text) }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const rows: unknown[] = []
    for (const line of text.split(/\r?\n/u)) {
      if (!line.trim()) continue
      try { rows.push(JSON.parse(line)) }
      catch (cause) { throw new ExportSourceError('unreadable-archive', 'Invalid JSON Lines transcript', { cause }) }
    }
    value = rows
  }
  const root = object(value)
  const records = Array.isArray(value) ? value : Array.isArray(root.conversations) ? root.conversations : [root]
  const exports = records.flatMap((item) => {
    const row = object(item)
    const list = row.mapping ? branch(row) : row.messages ?? row.chat_messages ?? row.history ?? row.turns ?? row.steps
    return Array.isArray(list) ? conversation(row, list, fallback) : []
  })
  return exports.length ? exports : conversation(root, records, fallback)
}

/** Reuse the validated import pipeline without unpacking files to disk or running imported actions.
 * @param fd - Staged upload descriptor.
 * @param limit - Maximum uncompressed bytes for a portable transcript import.
 * @param signal - Import cancellation.
 * @returns An original DeepSeek archive or normalized transcript entries.
 */
export async function openTranscript(fd: number, limit: number, signal: AbortSignal): Promise<ExportArchive> {
  const size = (await promisify(fstat)(fd)).size
  const header = Buffer.alloc(4)
  const readAt = promisify(read)
  await readAt(fd, header, 0, 4, 0)
  const chats: Conversation[] = []
  const now = new Date().toISOString()
  let remaining = limit
  const add = (data: Uint8Array) => {
    signal.throwIfAborted()
    for (const chat of parseTranscript(new TextDecoder().decode(data), now)) chats.push(chat)
  }
  if (header.toString('ascii', 0, 2) === 'PK') {
    const zip = await openExportArchive(fd, limit, signal)
    let native = false
    await zip.stream({
      select(entry) { if (entry.name === 'manifest.json') native = true; return false },
      async entry() { /* No entry bodies are requested. */ },
      reject(entry) { if (entry.name === 'manifest.json') native = true },
    }, signal)
    if (native) return zip
    await zip.stream({
      select(entry) {
        if (!/\.(?:jsonl?|md|txt)$/iu.test(entry.name)) return false
        remaining -= entry.originalSize
        if (remaining < 0) throw new ExportSourceError('unreadable-archive', 'Transcript archive exceeds the import limit')
        return true
      },
      async entry(_entry, bytes) { add(bytes) },
      reject() { throw new ExportSourceError('unreadable-archive', 'Unreadable transcript entry') },
    }, signal)
    if (!chats.length) return zip
  } else {
    if (size > limit) throw new ExportSourceError('unreadable-archive', 'Transcript exceeds the import limit')
    const data = Buffer.alloc(size)
    for (let offset = 0; offset < size;) {
      signal.throwIfAborted()
      const part = await readAt(fd, data, offset, Math.min(size - offset, 1024 * 1024), offset)
      if (!part.bytesRead) throw new ExportSourceError('unreadable-archive', 'Incomplete transcript')
      offset += part.bytesRead
    }
    add(data)
  }
  if (!chats.length) throw new ExportSourceError('unreadable-archive', 'No user dialogue found')
  const files = new Map<string, Uint8Array>()
  const save = (name: string, value: unknown) => files.set(name, Buffer.from(JSON.stringify(value)))
  save('manifest.json', { export_format_version: 3 })
  save('chat_session_index.json', chats.map(({ title, messages }, index) => {
    const id = 'chat-' + index
    const inserted_at = messages[0]?.time ?? now
    save('chat_sessions/' + id + '.json', { id, title, inserted_at,
      messages: messages.map((item, i) => ({ id: i + 1, parent_id: i || null, role: item.role,
        inserted_at: item.time, status: 'FINISHED', fragments: [{ type: item.role === 'USER' ? 'REQUEST' : 'RESPONSE', content: item.content }] })) })
    return { id, inserted_at, updated_at: messages.at(-1)?.time ?? now }
  }))
  return {
    async read(name, abort) { abort.throwIfAborted(); return files.get(name) },
    async stream(handler, abort) {
      for (const [name, bytes] of files) {
        abort.throwIfAborted()
        const entry = { name, size: bytes.length, originalSize: bytes.length, compression: 0 }
        if (handler.select(entry)) await handler.entry(entry, bytes)
      }
    },
  }
}

/**
 * Authenticated GET/HEAD /api/file reads bounded file responses through
 * the composed filesystem provider. Paths and MIME types do not restrict access;
 * the connection service authenticates requests before this handler. A request
 * without the current `v` version is redirected, uncached, to the versioned URL,
 * whose response is cacheable indefinitely.
 * @module @deepseek-ai/dsh-api-session-controller/media-references
 */

import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-attachment'
import { FsError, type FileSystem } from '@deepseek-ai/dsh-fs'
import mime from 'mime-types'

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  // HTML and SVG files may be opened directly on the authenticated API origin.
  'Content-Security-Policy': "sandbox; default-src 'none'",
}
const NO_STORE = { ...BASE_HEADERS, 'Cache-Control': 'private, no-store' }
// A versioned URL names one file version, so its response never changes.
const VERSIONED = { ...BASE_HEADERS, 'Cache-Control': 'private, max-age=31536000, immutable' }

function mediaRange(request: Request, size: number, headers: Record<string, string>,
  read: (offset: number, length: number) => Promise<Uint8Array>): Response {
  const range = request.headers.get('range')
  let offset = 0
  let end = size - 1
  headers['Accept-Ranges'] = 'bytes'
  if (range && request.method === 'GET') {
    const match = /^bytes=(\d*)-(\d*)$/u.exec(range)
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { ...NO_STORE, 'Content-Range': 'bytes */' + String(size) } })
    offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
    if (match[1] && match[2]) end = Math.min(end, Number(match[2]))
    if (offset > end) return new Response(null, { status: 416, headers: { ...NO_STORE, 'Content-Range': 'bytes */' + String(size) } })
    headers['Content-Range'] = `bytes ${offset}-${end}/${size}`
  }
  headers['Content-Length'] = String(end - offset + 1)
  if (request.method === 'HEAD') return new Response(null, { headers })
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      request.signal.throwIfAborted()
      if (offset > end) { controller.close(); return }
      const bytes = await read(offset, Math.min(256 * 1024, end - offset + 1))
      if (!bytes.length) throw new Error('Media changed during playback')
      controller.enqueue(bytes)
      offset += bytes.length
      if (offset > end) controller.close()
    },
  })
  return new Response(stream, { headers, status: range ? 206 : 200 })
}

async function serveFile(request: Request, fs: FileSystem, maxBytes: number): Promise<Response> {
  const fail = (status: number, text: string): Response =>
    new Response(request.method === 'HEAD' ? null : text, { status, headers: NO_STORE })
  const params = new URL(request.url).searchParams
  const path = params.get('path')
  if (path === null || path.length === 0) return fail(400, 'missing path')
  if (path.includes('\0') || !isAbsolute(path)) return fail(400, 'absolute path required')
  try {
    const target = await fs.resolve(path, { signal: request.signal })
    const info = await fs.stat(target, request.signal)
    if (info === undefined) return fail(404, 'not found')
    if (info.type !== 'file') return fail(403, 'not a regular file')
    const playable = /\.(?:mp4|m4v|webm|mov|mp3|wav|ogg|oga|opus|m4a|flac|aac)$/iu.test(target.displayPath)
    if (!playable && info.size !== undefined && info.size > maxBytes) return fail(413, 'file exceeds byte limit')
    if (params.get('v') !== info.version) {
      // Relative to the request URL, so deployment prefixes and the Desktop scheme are kept.
      const location = `?${new URLSearchParams({ path, v: info.version }).toString()}`
      return new Response(null, { status: 302, headers: { ...NO_STORE, Location: location } })
    }
    const headers: Record<string, string> = {
      ...VERSIONED,
      'Content-Type': mime.lookup(target.displayPath) || 'application/octet-stream',
    }
    if (playable && info.size !== undefined) {
      return mediaRange(request, info.size, headers, (offset, length) =>
        fs.readByteRange(target, { offset, length }, request.signal))
    }
    if (request.method === 'HEAD') {
      if (info.size !== undefined) headers['Content-Length'] = String(info.size)
      return new Response(null, { headers })
    }
    const bytes = await fs.readBytes(target, request.signal, maxBytes)
    headers['Content-Length'] = String(bytes.byteLength)
    return new Response(bytes.slice(), { headers })
  } catch (error: unknown) {
    if (!(error instanceof FsError)) throw error
    const statuses: Partial<Record<FsError['code'], number>> = {
      FS_NOT_FOUND: 404,
      FS_NOT_REGULAR_FILE: 403,
      FS_PERMISSION_DENIED: 403,
      FS_SANDBOX_DENIED: 403,
      FS_TOO_LARGE: 413,
      FS_ABORTED: 499,
    }
    return fail(statuses[error.code] ?? 500, error.code)
  }
}

/**
 * File-display contribution. The connection service supplies authentication;
 * `ctx.fs` supplies the execution world's paths, reads, and access policy.
 */
export const SessionMediaReferences = {
  inject: ['connection', 'fs', 'attachments'],
  apply(ctx: Context): void {
    const maxBytes = ctx.attachments.imageLimits.maxImageBytes
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/file',
      methods: ['GET', 'HEAD'],
      requestBody: 'buffered',
      fetch: request => serveFile(request, ctx.fs, maxBytes),
    }), 'session-controller: /api/file')
  },
}

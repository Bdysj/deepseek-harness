/** Native, bounded shortcuts for named local targets. Only validated data reaches the native helper or the fixed macOS program. */
import { homedir } from 'node:os'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import { NativeError } from './native-client.ts'

const leaf = z.string().trim().min(1).max(240)
  .refine(name => !/[\\/:*?"<>|]/u.test(name) && !name.endsWith('.') && !Array.from(name).some(c => c.charCodeAt(0) < 32))
// Network paths can send the user's credentials to another computer. A second colon selects an alternate data stream.
const local = z.string().trim().min(1).max(1024)
  .refine(path => (process.platform === 'win32' ? /^[a-z]:[\\/](?![\\/])[^:*?"<>|]*$/iu : /^\/(?!\/)/u).test(path)
    && !/[. ]$/u.test(path) && !Array.from(path).some(c => c.charCodeAt(0) < 32))
/** File types that open in a viewer or editor. Programs, scripts, shortcuts, installers and macro-enabled types stay excluded. */
const viewable = new RegExp(String.raw`\.(?:${[
  'pdf|txt|md|markdown|log|csv|tsv|json|ya?ml|xml|ini|toml|rtf', 'docx?|xlsx?|pptx?|od[tsp]',
  'png|jpe?g|gif|webp|bmp|tiff?|heic', 'mp[34]|m4a|wav|mov',
].join('|')})$`, 'iu')
const target = z.object({
  action: z.enum(['open_folder', 'present_folder', 'open_file', 'find']),
  location: z.enum(['desktop', 'documents', 'downloads', 'home']).default('desktop'),
  name: leaf.optional(),
  path: local.optional(),
}).strict()
const handler = z.object({ action: z.literal('resolve_browser'), url: z.string().min(1).max(4096) }).strict()
const website = z.object({
  action: z.literal('open_url'), url: z.string().min(1).max(4096), app: z.enum(['Chrome', 'Edge', 'Safari']).optional(),
  handler: z.string().optional(),
}).strict()

const draft = z.object({ action: z.literal('textedit_draft'), text: z.string().min(1).max(24000) }).strict()

const clipboard = z.object({
  action: z.enum(['read_clipboard', 'write_clipboard']), text: z.string().min(1).optional(), limit: z.number().int().positive(),
}).strict()

const mac = String.raw`
ObjC.import('AppKit')
function run() {
  const input=$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  const r=JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input,$.NSUTF8StringEncoding)))
  const reply = (status,path,matches=[]) => JSON.stringify({status,path,matches})
  if (r.action.endsWith('_clipboard')) {
    const board=$.NSPasteboard.generalPasteboard
    const read=()=>ObjC.unwrap(board.stringForType('public.utf8-plain-text'))
    if (r.action==='write_clipboard') {
      board.clearContents
      board.setStringForType(r.text,'public.utf8-plain-text')
      return reply(read()===r.text?'verified':'unverified',null)
    }
    const types=ObjC.deepUnwrap(board.types) || []
    if (types.includes('org.nspasteboard.ConcealedType')) return reply('concealed',null)
    if (!types.length) return reply('empty',null)
    const value=read()
    if (typeof value!=='string') return reply('not_text',null)
    return JSON.stringify({status:'read',matches:[],characters:value.length,text:value.slice(0,r.limit)})
  }
  if (r.action==='resolve_browser' || r.handler) {
    const appURL=$.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString(r.url))
    if (!ObjC.unwrap(appURL)) return reply('unavailable',null)
    const bundle=ObjC.unwrap($.NSBundle.bundleWithURL(appURL).bundleIdentifier)
    if (!bundle) return reply('unavailable',null)
    if (r.action==='resolve_browser') return reply('handler',bundle)
    if (r.handler!==bundle) return reply('unavailable',null)
  }
  if (r.action==='textedit_draft') {
    const editor=Application('TextEdit')
    const doc=editor.Document({text:r.text})
    editor.documents.push(doc)
    editor.activate()
    const verified=doc.text()===r.text && !doc.file()
    return reply(verified?'verified':'unverified',null)
  }
  if (r.action==='open_url') {
    if (r.app) {
      const bundle = {Chrome:'com.google.Chrome',Edge:'com.microsoft.edgemac',Safari:'com.apple.Safari'}[r.app]
      if (!$.NSWorkspace.sharedWorkspace.openURLsWithAppBundleIdentifierOptionsAdditionalEventParamDescriptorLaunchIdentifiers(
        [$.NSURL.URLWithString(r.url)], bundle, 0, null, null)) return reply('unavailable',r.url)
    } else if (!$.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString(r.url))) return reply('unavailable',r.url)
    return reply('dispatched',r.url)
  }
  const file = $.NSFileManager.defaultManager
  const root = r.location==='home' ? ObjC.unwrap($.NSHomeDirectory()) :
    ObjC.unwrap(file.URLsForDirectoryInDomains({desktop:12,documents:9,downloads:15}[r.location],1).firstObject.path)
  const path = r.path || (r.name ? root+'/'+r.name : root)
  const isDir = Ref()
  const exists = file.fileExistsAtPathIsDirectory(path,isDir)
  if (r.path && !exists) return reply('not_found',path)
  if (!exists || r.action==='find') {
    const entries=ObjC.deepUnwrap(file.contentsOfDirectoryAtPathError(root,null)) || []
    const hits=entries.filter(n=>n.toLowerCase().includes(r.name.toLowerCase())).slice(0,8).map(n=>root+'/'+n)
    if (!hits.length && r.action==='find') {
      const task=$.NSTask.alloc.init
      task.launchPath='/usr/bin/mdfind'
      task.arguments=['-onlyin',root,'-name',r.name]
      const pipe=$.NSPipe.pipe
      task.standardOutput=pipe
      task.launch
      const data=pipe.fileHandleForReading.readDataToEndOfFile
      task.waitUntilExit
      if (task.terminationStatus!==0) return reply('index_unavailable',null)
      const rows=ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data,$.NSUTF8StringEncoding)).split('\n')
      hits.push(...rows.filter(p=>p.startsWith(root+'/') && p.split('/').pop().toLowerCase()===r.name.toLowerCase()).slice(0,8))
    }
    return reply(hits.length?'matches':'not_found',null,hits)
  }
  if (Boolean(isDir[0])!==(r.action==='open_folder')) return reply('wrong_kind',path)
  if (!$.NSWorkspace.sharedWorkspace.openURL($.NSURL.fileURLWithPath(path))) return reply('unavailable',path)
  if (r.action==='open_file') return reply('dispatched',path)
  const finder=Application('Finder')
  finder.activate()
  let opened=false
  for (let i=0;i<r.attempts;i++) {
    const wins=finder.finderWindows()
    const index=wins.findIndex(w=>{
      try { return ObjC.unwrap($.NSURL.URLWithString(w.target().url()).path).normalize()===path.normalize() }
      catch (error) { return false }
    })
    opened=index>=0
    if (index===0 && finder.frontmost() && !wins[0].collapsed()) return JSON.stringify({status:'verified',path,matches:[],focused:true})
    if (opened && i===0) { wins[index].collapsed=false; wins[index].index=1 }
    delay(r.delay/1000)
  }
  return opened ? JSON.stringify({status:'opened',path,matches:[],focused:false}) : reply('unverified',path)
}
`
const reply = z.object({
  focused: z.boolean().nullable().optional(),
  status: z.enum(['opened', 'handler', 'verified', 'unverified', 'dispatched', 'matches', 'wrong_kind', 'unavailable', 'not_found', 'index_unavailable',
    'read', 'empty', 'concealed', 'not_text']),
  characters: z.number().optional(), text: z.string().optional(),
  path: z.string().nullable().optional(), matches: z.array(z.string()).max(8),
  window: z.object({ id: z.string(), title: z.string(), app: z.string().nullable() }).nullable().optional(),
})

/** Where a validated request runs: in the connected native helper, or in a macOS program of its own. */
export type TargetRoute = { native: (request: Record<string, JsonValue>) => Promise<JsonValue> } | Pick<SubprocessRuntime, 'spawn'>

/** Open or locate one named object without exposing a command interpreter to the model.
 * @param route Connected helper, or the managed process owner on macOS.
 * @param args Validated independently of the accessibility action schema.
 * @param signal Cancellation of this operation and its native process.
 * @param config Profile timing limits.
 * @returns A verified path, candidate list, or an explicit dispatch outcome.
 */
export async function desktopTarget(route: TargetRoute, args: unknown, signal: AbortSignal,
  config: { timeoutMs: number; graceMs: number; repaintMs: number; readbacks: number }) {
  const parsed = z.union([target, website, handler, draft, clipboard]).safeParse(args)
  if (!parsed.success) throw new ToolArgsError(['Use a local absolute path, a known location with a single name, or a public HTTP(S) URL.'])
  const request = parsed.data
  // JSON writes one character in at most six bytes.
  let maxBytes = 65536
  if ('limit' in request) maxBytes += request.limit * 6
  else if (request.action === 'textedit_draft') {
    if (process.platform !== 'darwin') throw new ToolArgsError(['TextEdit requires macOS'])
  } else if (request.action === 'open_url' || request.action === 'resolve_browser') {
    const url = URL.parse(request.url)
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || (process.platform === 'win32' && 'app' in request && request.app === 'Safari')) throw new ToolArgsError(['Unsupported URL or browser'])
    request.url = url.href
  } else {
    if (request.path && (request.name || request.action === 'find')) throw new ToolArgsError(['Pass either path, or location and name'])
    if (!request.name && !request.path && request.action !== 'open_folder' && request.action !== 'present_folder') throw new ToolArgsError(['Supply a path or name'])
    if (request.action === 'open_file' && !viewable.test(request.path ?? request.name ?? '')) {
      throw new ToolArgsError(['Only document, image and media files can be opened. Include the file extension, or use find with the partial name.'])
    }
  }
  const limits = { delay: config.repaintMs, attempts: config.readbacks }
  if ('native' in route) {
    const given = Object.entries(request).flatMap(([name, value]) => value === undefined ? [] : [[name, value] as const])
    return reply.parse(await route.native({ ...Object.fromEntries(given), ...limits }))
  }
  if (process.platform !== 'darwin') throw new NativeError('UNSUPPORTED', 'Local desktop required')
  const json = JSON.stringify({ ...request, ...limits })
  const stop = AbortSignal.any([signal, AbortSignal.timeout(config.timeoutMs)])
  const handle = route.spawn({ argv: ['/usr/bin/osascript', '-l', 'JavaScript', '-e', mac], cwd: homedir(), signal: stop, graceMs: config.graceMs,
    stdio: { stdin: { data: json }, stdout: { maxBytes }, stderr: { maxBytes: 4096 } } })
  try {
    const result = await handle.done
    signal.throwIfAborted()
    if (result.exitCode === 0) {
      const value: unknown = JSON.parse(handle.collected.stdout?.readFrom(0).text ?? 'null')
      return reply.parse(value)
    }
    throw new NativeError('DESKTOP_RESULT_UNKNOWN', 'Could not confirm the target. Check the window before retrying.')
  } finally {
    handle.terminate()
    if (!await handle.waitForExit()) throw new NativeError('DESKTOP_BUSY', 'Desktop process did not exit')
  }
}

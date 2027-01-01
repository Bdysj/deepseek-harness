/** Native, bounded shortcuts for named local targets. Only data crosses into the fixed platform programs. */
import { Buffer } from 'node:buffer'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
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

const windows = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
function Respond($status, $path, $matches, $focused = $null, $window = $null) {
  [Console]::Write((@{ status=$status; path=$path; focused=$focused; window=$window; matches=@($matches | Where-Object { $_ }) } | ConvertTo-Json -Compress))
  exit 0
}
if ($r.action -like '*_clipboard') {
  Add-Type -AssemblyName System.Windows.Forms
  $board = [Windows.Forms.Clipboard]
  if ($r.action -eq 'write_clipboard') {
    $board::SetText($r.text)
    if ($board::GetText() -ceq $r.text) { Respond 'verified' }
    Respond 'unverified'
  }
  $data = $board::GetDataObject()
  $formats = if ($data) { @($data.GetFormats()) } else { @() }
  if ($formats -contains 'ExcludeClipboardContentFromMonitorProcessing' -or $formats -contains 'Clipboard Viewer Ignore') { Respond 'concealed' }
  if (!$formats.Count) { Respond 'empty' }
  if (!$board::ContainsText()) { Respond 'not_text' }
  $value = $board::GetText()
  [Console]::Write((@{ status='read'; matches=@(); characters=$value.Length; text=$value.Substring(0, [Math]::Min($value.Length, $r.limit)) } | ConvertTo-Json -Compress))
  exit 0
}
$shell = New-Object -ComObject Shell.Application
if ($r.action -eq 'resolve_browser' -or $r.handler) {
  $scheme = ([uri]$r.url).Scheme
Add-Type -Namespace Dsh -Name Assoc -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shlwapi.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int AssocQueryString(uint flags, int kind, string scheme, string verb, System.Text.StringBuilder value, ref uint length);
'@
[uint32]$length=2048
$value=New-Object Text.StringBuilder 2048
$result=[Dsh.Assoc]::AssocQueryString(0x1000,2,$scheme,"open",$value,[ref]$length)
if ($result -ne 0) { Respond 'unavailable' }
  $name = [IO.Path]::GetFileNameWithoutExtension($value.ToString())
  if ($r.action -eq 'resolve_browser') { Respond 'handler' $name }
  if ($r.handler -ne $name) { Respond 'unavailable' }
}
if ($r.action -eq 'open_url') {
  $browser = if ($r.app -eq 'Chrome') { 'chrome.exe' } elseif ($r.app -eq 'Edge') { 'msedge.exe' }
  if ($browser) { $shell.ShellExecute($browser, $r.url, '', 'open', 1) }
  else { $shell.ShellExecute($r.url, '', '', 'open', 1) }
  # Allow the registered browser to receive the shell activation before the managed process exits.
  Start-Sleep -Milliseconds $r.delay
  Respond 'dispatched' $r.url
}
$root = switch ($r.location) {
 'desktop' { [Environment]::GetFolderPath('DesktopDirectory') }
 'documents' { [Environment]::GetFolderPath('MyDocuments') }
 'downloads' { $shell.NameSpace('shell:Downloads').Self.Path }
 'home' { [Environment]::GetFolderPath('UserProfile') }
}
if (!$root) { Respond 'unavailable' }
$path = if ($r.path) { [IO.Path]::GetFullPath($r.path) } elseif ($r.name) { [IO.Path]::Combine($root, $r.name) } else { $root }
$folder = [IO.Directory]::Exists($path)
$file = [IO.File]::Exists($path)
if ($r.path -and !($folder -or $file)) { Respond 'not_found' $path }
if ($r.action -eq 'find' -or !($folder -or $file)) {
  $hits = @([IO.Directory]::EnumerateFileSystemEntries($root) | Where-Object {
    [IO.Path]::GetFileName($_).IndexOf($r.name, [StringComparison]::OrdinalIgnoreCase) -ge 0
  } | Select-Object -First 8)
  if (!$hits.Count -and $r.action -eq 'find') {
    $conn = New-Object -ComObject ADODB.Connection
    try {
      $conn.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")
      $scope = $root.Replace("'","''").Replace('\','/')
      $needle = $r.name.Replace("'","''")
      $rs = $conn.Execute("SELECT TOP 8 System.ItemPathDisplay FROM SYSTEMINDEX WHERE SCOPE='file:$scope' AND System.FileName='$needle'")
      while (!$rs.EOF) { $hits += $rs.Fields.Item(0).Value; $rs.MoveNext() }
    } catch { Respond 'index_unavailable' }
    finally { if ($conn.State -ne 0) { $conn.Close() } }
  }
  if ($hits.Count) { Respond 'matches' $null $hits }
  Respond 'not_found'
}
if ($r.action -eq 'open_file' -and $file) {
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class DshTitles {
  delegate bool Visitor(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor v, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static object[] Find(string name, string stem) {
    object[] exact = null, loose = null;
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h)) return true;
      var s = new StringBuilder(1024); GetWindowText(h, s, 1024);
      var title = s.ToString().TrimStart('*', ' ', '\u25cf'); uint id; GetWindowThreadProcessId(h, out id);
      if (title.IndexOf(name, StringComparison.OrdinalIgnoreCase) == 0) { if (exact == null) exact = new object[] { h.ToInt64().ToString(), s.ToString(), (int)id }; }
      else if (title.Equals(stem, StringComparison.OrdinalIgnoreCase) || title.StartsWith(stem + " ", StringComparison.OrdinalIgnoreCase)) { if (loose == null) loose = new object[] { h.ToInt64().ToString(), s.ToString(), (int)id }; }
      return true;
    }, IntPtr.Zero);
    return exact ?? loose;
  }
}
'@
  $shell.ShellExecute($path, '', '', 'open', 1)
  for ($i=0; $i -lt $r.attempts * 2; $i++) {
    Start-Sleep -Milliseconds $r.delay
    $hit = [DshTitles]::Find([IO.Path]::GetFileName($path), [IO.Path]::GetFileNameWithoutExtension($path))
    if ($hit) {
      $app = (Get-Process -Id $hit[2] -ErrorAction SilentlyContinue).ProcessName
      Respond 'opened' $path $null $null @{ id=$hit[0]; title=$hit[1]; app=$app }
    }
  }
  Respond 'dispatched' $path
}
if (!$folder -or $r.action -notin @('open_folder','present_folder')) { Respond 'wrong_kind' }
Add-Type -Namespace Dsh -Name View -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr hwnd,int show);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool FlashWindow(System.IntPtr hwnd,bool invert);
[System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int GetWindowText(System.IntPtr hwnd,System.Text.StringBuilder text,int size);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetWindowPos(System.IntPtr h,System.IntPtr order,int x,int y,int w,int height,int flags);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetWindowRect(System.IntPtr h,out Rect r);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr WindowFromPoint(Point p);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr SendMessageTimeout(System.IntPtr h,int m,System.IntPtr w,System.IntPtr l,uint f,uint ms,out System.IntPtr result);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern void mouse_event(int flags,int x,int y,int data,System.UIntPtr extra);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr GetAncestor(System.IntPtr hwnd,uint flag);
struct Rect { public int left,top,right,bottom; }
struct Point { public int x,y; }
public static bool Present(System.IntPtr h) {
  Rect rect; Point old,now;
  if(!IsWindowVisible(h)||!GetWindowRect(h,out rect)||!GetCursorPos(out old)) return false;
  if(GetForegroundWindow()==h)return true;
  if(!SetWindowPos(h,new System.IntPtr(-1),0,0,0,0,19))return false;
  try {
    System.Threading.Thread.Sleep(80);
    for(int x=rect.right-205;x>rect.left+100;x-=36){
      Point p=new Point{x=x,y=rect.top+25};
      System.IntPtr code;
      var target=WindowFromPoint(p);
      if(GetAncestor(target,2)!=h || SendMessageTimeout(target,132,System.IntPtr.Zero,new System.IntPtr((p.y<<16)|(p.x&65535)),2,80,out code)==System.IntPtr.Zero || code.ToInt32()!=2) continue;
      if(!GetCursorPos(out now)||now.x!=old.x||now.y!=old.y||GetAsyncKeyState(1)<0||GetAsyncKeyState(2)<0)return false;
      if(!SetCursorPos(p.x,p.y))return false;
      try {
        if(!GetCursorPos(out now)||now.x!=p.x||now.y!=p.y||WindowFromPoint(p)!=target)return false;
        mouse_event(6,0,0,0,System.UIntPtr.Zero);
        System.Threading.Thread.Sleep(80);
        return GetForegroundWindow()==h;
      } finally { if(GetCursorPos(out now)&&now.x==p.x&&now.y==p.y)SetCursorPos(old.x,old.y); }
    }
    return false;
  } finally { SetWindowPos(h,new System.IntPtr(-2),0,0,0,0,19); }
}
'@
function FolderWindow {
  foreach ($w in $shell.Windows()) {
    try {
      if ($w.FullName -notlike '*\explorer.exe' -or $w.Document.Folder.Self.Path -ne $path) { continue }
      $h = [IntPtr][int]$w.HWND
      $title = New-Object Text.StringBuilder 1024
      [void][Dsh.View]::GetWindowText($h,$title,1024)
      if (!$r.name -or $title.ToString().IndexOf($r.name,[StringComparison]::OrdinalIgnoreCase) -ge 0) { return $h }
    } catch { continue }
  }
}
if ($r.action -eq 'open_folder') { $shell.Open($path) }
$tried = $null
for ($i=0; $i -lt $r.attempts; $i++) {
  $h = FolderWindow
  if ($h) {
    if ($tried -ne $h) {
      if (![Dsh.View]::IsWindowVisible($h) -or [Dsh.View]::IsIconic($h)) { [void][Dsh.View]::ShowWindowAsync($h,9) }
      [void][Dsh.View]::SetForegroundWindow($h)
      if ($r.action -eq 'present_folder' -and [Dsh.View]::GetForegroundWindow() -ne $h) {
        [void][Dsh.View]::Present($h)
      }
      $tried = $h
    }
    if ([Dsh.View]::GetForegroundWindow() -eq $h -and ![Dsh.View]::IsIconic($h)) { Respond 'verified' $path $null $true }
  }
  Start-Sleep -Milliseconds $r.delay
}
if ($h) { if ($r.action -eq 'present_folder') { [void][Dsh.View]::FlashWindow($h,$true) }; Respond 'opened' $path $null $false }
Respond 'unverified' $path
`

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

/** Open or locate one named object without exposing a command interpreter to the model.
 * @param subprocess Managed process owner.
 * @param args Validated independently of the accessibility action schema.
 * @param signal Cancellation of this operation and its native process.
 * @param config Profile timing limits.
 * @returns A verified path, candidate list, or an explicit dispatch outcome.
 */
export async function desktopTarget(subprocess: Pick<SubprocessRuntime, 'spawn'>, args: unknown, signal: AbortSignal,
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
  if (process.platform !== 'win32' && process.platform !== 'darwin') throw new NativeError('UNSUPPORTED', 'Local desktop required')
  const json = JSON.stringify({ ...request, delay: config.repaintMs, attempts: config.readbacks })
  const script = '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)\n$r=[Console]::In.ReadToEnd() | ConvertFrom-Json\n' + windows
  const argv = process.platform === 'darwin' ? ['/usr/bin/osascript', '-l', 'JavaScript', '-e', mac]
    : [join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
  const stop = AbortSignal.any([signal, AbortSignal.timeout(config.timeoutMs)])
  const handle = subprocess.spawn({ argv, cwd: homedir(), signal: stop, graceMs: config.graceMs,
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

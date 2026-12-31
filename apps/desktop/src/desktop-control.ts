/** Non-activating desktop feedback and the native emergency stop for Computer use. */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { BrowserWindow, globalShortcut, screen } from 'electron'
import type { DesktopHostChannel } from './host-process.ts'

const surface = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
html,body { background:transparent; margin:0; overflow:hidden; pointer-events:none; }
body { position:fixed; inset:0; animation:enter .35s ease-out; transition:opacity .6s; }
body::after { opacity:.30; content:""; position:absolute; inset:0;
  background:rgb(255,138,50);
  --fade:#000 0%,rgba(0,0,0,.78) 1%,rgba(0,0,0,.5) 3%,rgba(0,0,0,.28) 5%,rgba(0,0,0,.125) 7%,transparent 10%;
  mask-image:linear-gradient(to right,var(--fade)),linear-gradient(to left,var(--fade)),
             linear-gradient(to bottom,var(--fade)),linear-gradient(to top,var(--fade));
  animation:breathe 3.6s ease-in-out infinite alternate; }
@keyframes enter { from { opacity:0 } }
@keyframes breathe { from {opacity:.26} to {opacity:.32} }
@media (prefers-reduced-motion:reduce) { body,body::after {animation:none} body::after {opacity:.30} }
body.quiet::after{display:none}
aside{display:flex;align-items:center;gap:10px;position:absolute;top:18px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(28,24,23,.95);border:1px solid #ff954b99;border-radius:24px;color:#fff5ec;padding:9px 16px;font:500 14px "Segoe UI","Microsoft YaHei UI",sans-serif;box-shadow:0 4px 18px #27110433}
i{width:10px;height:14px;transform:rotate(-22deg);clip-path:polygon(0 0,100% 72%,48% 72%,0 100%);background:#ff994d}
kbd{color:#ffc48b;border:1px solid #ffae6366;border-radius:5px;padding:1px 5px;font:600 12px sans-serif}
</style></head><body><aside><i></i>Deepshit 正在使用你的电脑 <kbd>Esc</kbd>以取消</aside></body></html>`

function glow(animated: boolean) {
  const windows = new Map<number, BrowserWindow>()
  const update = () => {
    const displays = screen.getAllDisplays()
    for (const [id, win] of windows) {
      if (!displays.some(d => d.id === id)) { windows.delete(id); win.destroy() }
    }
    for (const { id, bounds } of displays) {
      const existing = windows.get(id)
      if (existing && !existing.isDestroyed()) { existing.setBounds(bounds); continue }
      const win = new BrowserWindow({
        ...bounds, transparent: true, frame: false, show: false, focusable: false, skipTaskbar: true, hasShadow: false,
        enableLargerThanScreen: true, roundedCorners: false, backgroundColor: '#00000000',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
      })
      windows.set(id, win)
      win.setIgnoreMouseEvents(true)
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
      win.setBounds(bounds)
      void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(animated ? surface : surface.replace('<body>', '<body class="quiet">'))).then(() => {
        if (windows.get(id) === win && !win.isDestroyed()) win.showInactive()
      }).catch((error: unknown) => {
        if (!win.isDestroyed()) { win.destroy(); console.error('Desktop indicator unavailable', error) }
      })
    }
  }
  screen.on('display-added', update)
  screen.on('display-removed', update)
  screen.on('display-metrics-changed', update)
  const close = (instant = false) => {
    screen.removeListener('display-added', update)
    screen.removeListener('display-removed', update)
    screen.removeListener('display-metrics-changed', update)
    for (const win of windows.values()) {
      if (win.isDestroyed()) continue
      if (instant || !win.isVisible()) { win.destroy(); continue }
      void win.webContents.executeJavaScript("document.body.style.opacity='0'").catch(() => {
        if (!win.isDestroyed()) win.destroy()
      })
      setTimeout(() => { if (!win.isDestroyed()) win.destroy() }, 650).unref()
    }
    windows.clear()
  }
  try { update() } catch (error) { close(); console.error('Desktop indicator unavailable', error) }
  return close
}

function escapeState(runtime: string): () => boolean {
  const ffi = createRequire(join(runtime, 'package.json'))('koffi') as typeof import('koffi')
  if (process.platform === 'win32') {
    const key = ffi.load('user32.dll').func('short __stdcall GetAsyncKeyState(int)')
    return () => !!(key(27) & 0x8000)
  }
  const key = ffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
    .func('bool CGEventSourceKeyState(int, uint16_t)')
  return () => Boolean(key(0, 53))
}

function watchEscape(runtime: string, stop: () => void) {
  const press = stop
  try {
    const down = escapeState(runtime)
    let held = down()
    const timer = setInterval(() => {
      const next = down()
      if (next && !held) press()
      held = next
    }, 12)
    return () => { clearInterval(timer) }
  } catch (error) {
    console.warn('Native Escape state unavailable, using a temporary shortcut', error)
    const registered = globalShortcut.register('Escape', press)
    if (!registered) throw new Error('Cannot monitor the desktop emergency stop')
    return () => { globalShortcut.unregister('Escape') }
  }
}

/** Bind the overlay and Escape listener to a single desktop host lifetime.
 * @param runtime Directory holding the packaged native libraries.
 * @returns A private Electron parent/child channel.
 */
export function desktopControlChannel(runtime: string): DesktopHostChannel {
  return {
    attach(child) {
      let unwatch: (() => void) | undefined
      let hide: ((instant?: boolean) => void) | undefined
      const clear = () => { unwatch?.(); unwatch = undefined; hide?.(); hide = undefined }
      const stop = () => {
        hide?.(true)
        hide = undefined
        clear()
        if (child.connected) child.send({ type: 'desktop-stop' }, (error) => {
          if (error) console.error('Desktop stop failed', error)
        })
      }
      child.once?.('exit', () => { hide?.(true); hide = undefined; clear() })
      return (message) => {
        if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'desktop-control') return false
        if (!('active' in message) || message.active !== true) clear()
        else {
          try {
            unwatch ??= watchEscape(runtime, stop)
            hide ??= glow('glow' in message && message.glow === true)
          } catch (error) { console.error(error); stop() }
        }
        return true
      }
    },
  }
}

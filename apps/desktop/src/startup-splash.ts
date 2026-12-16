/** Optional cold-start window. It owns only its packaged media and its own dismissal. */

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, nativeTheme, session } from 'electron'
import type { DesktopLocale } from './locale.ts'

/** Suppress the splash on a process relaunch initiated by Desktop. */
export const SKIP_STARTUP_SPLASH_ARGUMENT = '--dsh-skip-startup-splash'

const MAX_STARTUP_SPLASH_MS = 5_600
const splashCopy = {
  en: { skip: 'Skip', disclosure: 'Unofficial fork' },
  'zh-CN': { skip: '跳过', disclosure: '非官方分支' },
  ja: { skip: 'スキップ', disclosure: '非公式フォーク' },
  es: { skip: 'Omitir', disclosure: 'Bifurcación no oficial' },
  fr: { skip: 'Passer', disclosure: 'Fork non officiel' },
  de: { skip: 'Überspringen', disclosure: 'Inoffizieller Fork' },
  ru: { skip: 'Пропустить', disclosure: 'Неофициальный форк' },
  pt: { skip: 'Pular', disclosure: 'Fork não oficial' },
} satisfies Record<DesktopLocale['id'], { skip: string; disclosure: string }>

/**
 * Start an isolated, time-bounded splash without delaying or changing startup decisions.
 * Call once per process, with the hidden primary window already created.
 * @param locale - cached startup locale used for the Skip control.
 * @returns the isolated window and its disposer, if this launch is eligible.
 */
export function startDesktopSplash(locale: DesktopLocale['id']): { window: BrowserWindow; dismiss: () => void } | undefined {
  if ((process.platform !== 'darwin' && process.platform !== 'win32')
    || process.argv.includes(SKIP_STARTUP_SPLASH_ARGUMENT) || process.argv.includes('--updated')) return undefined

  const screenReaderEnabled = (): boolean => app.getAccessibilitySupportFeatures().includes('screenReader')
  let window: BrowserWindow | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  const dismiss = (): void => { window?.destroy() }
  const onAccessibilityChange = (): void => { if (screenReaderEnabled()) dismiss() }
  const onFailure = (error: unknown): void => {
    console.warn('Desktop startup splash unavailable:', error)
    dismiss()
  }

  try {
    if (screenReaderEnabled()) return undefined
    const expiresAt = performance.now() + MAX_STARTUP_SPLASH_MS
    const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
    const copy = splashCopy[locale]
    const root = pathToFileURL(`${join(app.getAppPath(), 'renderer', 'splash')}/`)
    const page = new URL('index.html', root)
    page.search = new URLSearchParams({ theme, locale, ...copy }).toString()
    const ready = new URL('#ready', page).href
    const dismissed = new URL('#dismiss', page).href
    const allowed = new Set([page.href, ...['splash.css', 'splash.js', `deepshit-splash-${theme}.mp4`]
      .map(path => new URL(path, root).href)])
    const isolatedSession = session.fromPartition('dsh-startup-splash', { cache: false })
    isolatedSession.webRequest.onBeforeRequest((request, allow) => { allow({ cancel: !allowed.has(request.url) }) })
    isolatedSession.setPermissionCheckHandler(() => false)
    isolatedSession.setPermissionRequestHandler((_contents, _permission, reply) => { reply(false) })

    const splash = new BrowserWindow({
      width: 660,
      height: 368,
      center: true,
      frame: false,
      show: false,
      skipTaskbar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: theme === 'dark' ? '#111d34' : '#eef3ff',
      title: `deepshit · ${copy.disclosure}`,
      webPreferences: {
        session: isolatedSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: false,
        disableDialogs: true,
        navigateOnDragDrop: false,
      },
    })
    window = splash
    splash.once('closed', () => {
      window = undefined
      clearTimeout(deadline)
      app.off('accessibility-support-changed', onAccessibilityChange)
    })
    let painted = false
    let playing = false
    const showIfReady = (): void => {
      if (window === undefined || !painted || !playing) return
      if (performance.now() >= expiresAt || screenReaderEnabled()) { dismiss(); return }
      try { window.show() } catch (error) { onFailure(error) }
    }
    const contents = splash.webContents
    contents.setAudioMuted(true)
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-frame-navigate', (event) => { event.preventDefault() })
    contents.on('will-redirect', (event) => { event.preventDefault() })
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return
      // Only this window's bundled document can signal readiness or close it. No IPC or preload.
      if (url === dismissed) dismiss()
      else if (url === ready && !playing) { playing = true; showIfReady() }
    })
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); dismiss() }
    })
    contents.once('render-process-gone', (_event, details) => { onFailure(details.reason) })
    splash.once('unresponsive', () => { onFailure('unresponsive renderer') })
    splash.once('ready-to-show', () => { painted = true; showIfReady() })
    app.on('accessibility-support-changed', onAccessibilityChange)
    deadline = setTimeout(dismiss, Math.max(0, expiresAt - performance.now()))
    void splash.loadURL(page.href).catch((error: unknown) => { if (window !== undefined) onFailure(error) })
    return { window: splash, dismiss }
  } catch (error) {
    onFailure(error)
    return undefined
  }
}

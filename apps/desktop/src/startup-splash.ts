/** Optional cold-start window. It owns only its packaged media and its own smooth handoff. */

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, nativeTheme, session } from 'electron'
import type { DesktopLocale } from './locale.ts'

/** Suppress the splash on a process relaunch initiated by Desktop. */
export const SKIP_STARTUP_SPLASH_ARGUMENT = '--dsh-skip-startup-splash'

/** Safety ceiling covering 5s playback + 1s fade-out + load headroom. */
const MAX_STARTUP_SPLASH_MS = 8_000
/** Smooth cross-fade duration after natural video completion. */
export const SPLASH_FADE_OUT_MS = 1_000
/** Crisp fade duration when user explicitly skips via button or Escape. */
const SKIP_FADE_OUT_MS = 220
/** Slight lead before fading the target window in underneath the dissolving splash. */
const TARGET_FADE_OVERLAP_DELAY_MS = 150
const FADE_TICK_MS = 16

const SPLASH_TAGLINE = 'Shit everything you want'
const splashCopy = {
  en: { skip: 'Skip', tagline: SPLASH_TAGLINE },
  'zh-CN': { skip: '跳过', tagline: SPLASH_TAGLINE },
  ja: { skip: 'スキップ', tagline: SPLASH_TAGLINE },
  es: { skip: 'Omitir', tagline: SPLASH_TAGLINE },
  fr: { skip: 'Passer', tagline: SPLASH_TAGLINE },
  de: { skip: 'Überspringen', tagline: SPLASH_TAGLINE },
  ru: { skip: 'Пропустить', tagline: SPLASH_TAGLINE },
  pt: { skip: 'Pular', tagline: SPLASH_TAGLINE },
} satisfies Record<DesktopLocale['id'], { skip: string; tagline: string }>

export interface DesktopStartupSplash {
  readonly window: BrowserWindow
  /** Immediately destroy the splash without waiting (used for quit, crash, or blocking updates). */
  readonly dismiss: () => void
  /**
   * Wait until the splash finishes playing (or is skipped/closed), then fade the splash out
   * over 1 second while revealing the target window smoothly underneath.
   */
  readonly handoff: (revealTarget: (fadeInMs: number) => void) => Promise<void>
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * Smoothly animate a BrowserWindow's opacity on macOS and Windows.
 * Falls back immediately when `setOpacity` is unavailable (e.g., headless tests or Linux).
 */
function isWindowAlive<T extends { isDestroyed?: () => boolean }>(win: T | undefined): win is T {
  return win !== undefined && (typeof win.isDestroyed !== 'function' || !win.isDestroyed())
}

export function animateWindowOpacity(
  win: { isDestroyed?: () => boolean; setOpacity?: (opacity: number) => void },
  from: number,
  to: number,
  durationMs: number,
): Promise<void> {
  if (!isWindowAlive(win) || typeof win.setOpacity !== 'function' || durationMs <= 0) {
    if (isWindowAlive(win) && typeof win.setOpacity === 'function') {
      try { win.setOpacity(to) } catch { /* Best-effort native opacity. */ }
    }
    return Promise.resolve()
  }
  try { win.setOpacity(from) } catch { return Promise.resolve() }
  return new Promise((resolve) => {
    const start = performance.now()
    const timer = setInterval(() => {
      if (!isWindowAlive(win)) {
        clearInterval(timer)
        resolve()
        return
      }
      const progress = Math.min(1, (performance.now() - start) / durationMs)
      const value = from + (to - from) * easeInOutCubic(progress)
      try { win.setOpacity?.(value) } catch { /* Best-effort native opacity. */ }
      if (progress >= 1) {
        clearInterval(timer)
        resolve()
      }
    }, FADE_TICK_MS)
  })
}

/**
 * Start an isolated, time-bounded splash that plays cleanly before cross-fading into the first window.
 * Call once per process, with the hidden primary window already created.
 * @param locale - cached startup locale used for the Skip control.
 * @returns the isolated window, immediate disposer, and smooth handoff hook, if eligible.
 */
export function startDesktopSplash(locale: DesktopLocale['id']): DesktopStartupSplash | undefined {
  if ((process.platform !== 'darwin' && process.platform !== 'win32')
    || process.argv.includes(SKIP_STARTUP_SPLASH_ARGUMENT) || process.argv.includes('--updated')) return undefined

  const screenReaderEnabled = (): boolean => app.getAccessibilitySupportFeatures().includes('screenReader')
  let window: BrowserWindow | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  let revealDelay: ReturnType<typeof setTimeout> | undefined
  let playbackEnded = false
  let fading = false
  let closed = false
  let pendingReveal: ((fadeInMs: number) => void) | undefined
  const handoffWaiters: Array<() => void> = []

  const settleHandoff = (): void => {
    while (handoffWaiters.length > 0) handoffWaiters.shift()?.()
  }

  const destroyNow = (): void => {
    clearTimeout(deadline)
    clearTimeout(revealDelay)
    deadline = undefined
    revealDelay = undefined
    const target = window
    window = undefined
    closed = true
    if (isWindowAlive(target)) target.destroy()
    settleHandoff()
  }

  const triggerPendingReveal = (fadeInMs: number): void => {
    const reveal = pendingReveal
    pendingReveal = undefined
    reveal?.(fadeInMs)
  }

  const beginFadeOut = (fadeOutMs: number): void => {
    if (fading || closed) return
    fading = true
    clearTimeout(deadline)
    deadline = undefined
    const target = window
    if (!isWindowAlive(target)) {
      triggerPendingReveal(0)
      destroyNow()
      return
    }
    const overlapDelay = fadeOutMs >= 600 ? TARGET_FADE_OVERLAP_DELAY_MS : 0
    const targetFadeInMs = Math.max(0, fadeOutMs - overlapDelay)
    if (pendingReveal !== undefined) {
      if (overlapDelay > 0) {
        revealDelay = setTimeout(() => { triggerPendingReveal(targetFadeInMs) }, overlapDelay)
      } else {
        triggerPendingReveal(targetFadeInMs)
      }
    }
    void animateWindowOpacity(target, 1, 0, fadeOutMs).then(() => {
      triggerPendingReveal(0)
      destroyNow()
    })
  }

  const dismiss = (): void => {
    triggerPendingReveal(0)
    destroyNow()
  }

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
    const ended = new URL('#ended', page).href
    const dismissed = new URL('#dismiss', page).href
    const allowed = new Set([page.href, ...['splash.css', 'splash.js', `deepshit-splash-${theme}.mp4`]
      .map(path => new URL(path, root).href)])
    const isolatedSession = session.fromPartition('dsh-startup-splash', { cache: false })
    isolatedSession.webRequest.onBeforeRequest((request, allow) => { allow({ cancel: !allowed.has(request.url) }) })
    isolatedSession.setPermissionCheckHandler(() => false)
    isolatedSession.setPermissionRequestHandler((_contents, _permission, reply) => { reply(false) })

    const splash = new BrowserWindow({
      width: 720,
      height: 405,
      center: true,
      frame: false,
      show: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: theme === 'dark' ? '#0e172e' : '#f3f6fd',
      title: `DeepShit Harness · ${copy.tagline}`,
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
      closed = true
      clearTimeout(deadline)
      clearTimeout(revealDelay)
      app.off('accessibility-support-changed', onAccessibilityChange)
      triggerPendingReveal(0)
      settleHandoff()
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
      // Only this window's bundled document can signal readiness, natural completion, or dismissal.
      if (url === dismissed) {
        if (playing && painted) beginFadeOut(SKIP_FADE_OUT_MS)
        else dismiss()
      } else if (url === ended) {
        playbackEnded = true
        if (pendingReveal !== undefined) {
          beginFadeOut(SPLASH_FADE_OUT_MS)
        } else {
          // Wait briefly on the crisp final frame if the backend is still finishing up, then fade out.
          clearTimeout(deadline)
          deadline = setTimeout(() => { beginFadeOut(SPLASH_FADE_OUT_MS) }, 1_200)
        }
      } else if (url === ready && !playing) {
        playing = true
        showIfReady()
      }
    })
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        if (playing && painted) beginFadeOut(SKIP_FADE_OUT_MS)
        else dismiss()
      }
    })
    contents.once('render-process-gone', (_event, details) => { onFailure(details.reason) })
    splash.once('unresponsive', () => { onFailure('unresponsive renderer') })
    splash.once('ready-to-show', () => { painted = true; showIfReady() })
    app.on('accessibility-support-changed', onAccessibilityChange)
    deadline = setTimeout(() => {
      if (playing && painted) beginFadeOut(SPLASH_FADE_OUT_MS)
      else dismiss()
    }, Math.max(0, expiresAt - performance.now()))
    void splash.loadURL(page.href).catch((error: unknown) => { if (window !== undefined) onFailure(error) })

    const handoff = (revealTarget: (fadeInMs: number) => void): Promise<void> => {
      if (closed || !isWindowAlive(window)) {
        revealTarget(0)
        return Promise.resolve()
      }
      pendingReveal = revealTarget
      if (fading) {
        // Already mid-fade (e.g., user just clicked Skip): reveal target smoothly right away.
        triggerPendingReveal(SKIP_FADE_OUT_MS)
      } else if (playbackEnded) {
        beginFadeOut(SPLASH_FADE_OUT_MS)
      }
      return new Promise((resolve) => {
        if (closed) resolve()
        else handoffWaiters.push(resolve)
      })
    }

    return { window: splash, dismiss, handoff }
  } catch (error) {
    onFailure(error)
    return undefined
  }
}

import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BrowserWindowConstructorOptions } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SKIP_STARTUP_SPLASH_ARGUMENT, startDesktopSplash } from '../src/startup-splash.ts'

const electron = vi.hoisted(() => ({
  createWindow: vi.fn(),
  theme: { shouldUseDarkColors: false },
  request: vi.fn<(...args: [(request: { url: string }, reply: (response: { cancel: boolean }) => void) => void]) => void>(),
  permissionCheck: vi.fn(),
  permissionRequest: vi.fn(),
  accessibility: vi.fn<() => string[]>(),
}))

vi.mock('electron', () => {
  const isolated = { webRequest: { onBeforeRequest: electron.request }, setPermissionCheckHandler: electron.permissionCheck,
    setPermissionRequestHandler: electron.permissionRequest }
  const app = Object.assign(new EventEmitter(), {
    getAppPath: () => join(process.cwd(), 'desktop fixture'), getAccessibilitySupportFeatures: electron.accessibility,
  })
  return { app, BrowserWindow: electron.createWindow, nativeTheme: electron.theme, session: { fromPartition: () => isolated } }
})

import { app } from 'electron'

function fakeWindow() {
  let destroyed = false
  const webContents = Object.assign(new EventEmitter(), { setAudioMuted: vi.fn(), setWindowOpenHandler: vi.fn() })
  const win = Object.assign(new EventEmitter(), {
    webContents,
    loadURL: vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined),
    show: vi.fn(),
    setOpacity: vi.fn(),
    isDestroyed: () => destroyed,
    destroy: vi.fn(() => {
      destroyed = true
      webContents.removeAllListeners()
      win.emit('closed')
      win.removeAllListeners()
    }),
  })
  return win
}

let window: ReturnType<typeof fakeWindow>

function fragment(hash: string, isMainFrame = true, origin?: string): void {
  const page = origin ?? window.loadURL.mock.lastCall![0]
  window.webContents.emit('did-navigate-in-page', {}, `${page}${hash}`, isMainFrame)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('process', { ...process, platform: 'win32', argv: [] })
  vi.clearAllMocks()
  electron.theme.shouldUseDarkColors = false
  electron.accessibility.mockReturnValue([])
  window = fakeWindow()
  electron.createWindow.mockImplementation(function (_options: BrowserWindowConstructorOptions) { return window })
})

afterEach(() => {
  app.removeAllListeners('accessibility-support-changed')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['#ready first', 'paint first'])('shows only after its bundled page paints and presents a video frame (%s)', (order) => {
  const splash = startDesktopSplash('en')!
  expect(window.show).not.toHaveBeenCalled()
  if (order === 'paint first') {
    window.emit('ready-to-show')
    expect(window.show).not.toHaveBeenCalled()
    fragment('#ready')
  } else {
    fragment('#ready')
    expect(window.show).not.toHaveBeenCalled()
    window.emit('ready-to-show')
  }
  expect(window.show).toHaveBeenCalledOnce()
  splash.dismiss()
  vi.advanceTimersByTime(6_000)
  expect(window.destroy).toHaveBeenCalledOnce()
  expect(app.listenerCount('accessibility-support-changed')).toBe(0)
})

it('limits the sandboxed renderer to the selected media and local document assets', () => {
  electron.theme.shouldUseDarkColors = true
  startDesktopSplash('zh-CN')
  expect(electron.createWindow).toHaveBeenCalledWith(expect.objectContaining({ show: false, skipTaskbar: true, webPreferences: {
    session: expect.anything(), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
    devTools: false, disableDialogs: true, navigateOnDragDrop: false,
  } }))
  const url = new URL(window.loadURL.mock.lastCall![0])
  expect(url.searchParams.get('theme')).toBe('dark')
  expect(url.searchParams.has('skip')).toBe(false)
  expect(url.searchParams.get('locale')).toBe('zh-CN')
  expect(url.searchParams.get('tagline')).toBe('Shit everything you want')
  const reply = vi.fn()
  const filter = electron.request.mock.lastCall![0]
  for (const permitted of [url.href, ...['splash.js', 'splash.css', 'deepshit-splash-dark.mp4'].map(path => new URL(path, url).href)]) {
    filter({ url: permitted }, reply)
    expect(reply).toHaveBeenLastCalledWith({ cancel: false })
  }
  for (const blocked of ['https://example.org/clip.mp4', '../welcome.html', 'deepshit-splash-light.mp4', 'splash.js?override']) {
    filter({ url: new URL(blocked, url).href }, reply)
    expect(reply).toHaveBeenLastCalledWith({ cancel: true })
  }
  expect(electron.permissionCheck.mock.lastCall![0]()).toBe(false)
  electron.permissionRequest.mock.lastCall![0]({}, 'media', reply)
  expect(reply).toHaveBeenLastCalledWith(false)
  expect(window.webContents.setWindowOpenHandler.mock.lastCall![0]()).toEqual({ action: 'deny' })
  expect(window.webContents.setAudioMuted).toHaveBeenCalledWith(true)
  for (const event of ['will-frame-navigate', 'will-redirect']) {
    const preventDefault = vi.fn()
    window.webContents.emit(event, { preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
  }
})

it('accepts a dismissal fragment only from the exact bundled main frame', () => {
  startDesktopSplash('en')
  const other = pathToFileURL(join(process.cwd(), 'other.html')).href
  fragment('#dismiss', true, other)
  fragment('#dismiss', false)
  expect(window.destroy).not.toHaveBeenCalled()
  fragment('#dismiss')
  expect(window.destroy).toHaveBeenCalledOnce()
  expect(window.show).not.toHaveBeenCalled()
})

it('dismisses on Escape without sending the input on to the page', () => {
  startDesktopSplash('en')
  const preventDefault = vi.fn()
  window.webContents.emit('before-input-event', { preventDefault }, { key: 'Escape', type: 'keyUp' })
  expect(window.destroy).not.toHaveBeenCalled()
  window.webContents.emit('before-input-event', { preventDefault }, { key: 'Escape', type: 'keyDown' })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(window.destroy).toHaveBeenCalledOnce()
})

it('destroys a stalled splash by its wall-clock limit', () => {
  startDesktopSplash('en')
  vi.advanceTimersByTime(7_999)
  expect(window.destroy).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(window.destroy).toHaveBeenCalledOnce()
  expect(window.show).not.toHaveBeenCalled()
})

it('waits for natural video end, fades out over 1 second, and hands off smoothly to the target window', async () => {
  const splash = startDesktopSplash('en')!
  window.emit('ready-to-show')
  fragment('#ready')
  expect(window.show).toHaveBeenCalledOnce()

  const reveal = vi.fn()
  let handedOff = false
  const done = splash.handoff(reveal).then(() => { handedOff = true })

  // Still playing: neither revealed nor destroyed yet.
  expect(reveal).not.toHaveBeenCalled()
  expect(window.destroy).not.toHaveBeenCalled()

  // Video ends naturally at 5s -> triggers 1000ms smooth cross-fade.
  fragment('#ended')
  expect(window.setOpacity).toHaveBeenCalledWith(1)
  vi.advanceTimersByTime(150)
  expect(reveal).toHaveBeenCalledWith(850)
  expect(window.destroy).not.toHaveBeenCalled()

  vi.advanceTimersByTime(900)
  await done
  expect(handedOff).toBe(true)
  expect(window.destroy).toHaveBeenCalledOnce()
})

it.each(['crash', 'unresponsive', 'failed load', 'failed creation'])('contains a %s without showing the splash', async (failure) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  if (failure === 'failed creation') electron.createWindow.mockImplementationOnce(function () { throw new Error('mock create failure') })
  if (failure === 'failed load') window.loadURL.mockRejectedValueOnce(new Error('mock load failure'))
  const splash = startDesktopSplash('en')
  if (failure === 'crash') window.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  if (failure === 'unresponsive') window.emit('unresponsive')
  await Promise.resolve()
  expect(warn).toHaveBeenCalledOnce()
  if (failure === 'failed creation') expect(splash).toBeUndefined()
  else expect(window.destroy).toHaveBeenCalledOnce()
  expect(window.show).not.toHaveBeenCalled()
  expect(app.listenerCount('accessibility-support-changed')).toBe(0)
})

it.each(['relaunch', 'update', 'screen reader', 'linux'])('does not create a window for %s', (reason) => {
  if (reason === 'relaunch') process.argv = ['app', SKIP_STARTUP_SPLASH_ARGUMENT]
  if (reason === 'update') process.argv = ['app', '--updated']
  if (reason === 'screen reader') electron.accessibility.mockReturnValue(['nativeAPIs', 'screenReader'])
  if (reason === 'linux') vi.stubGlobal('process', { ...process, platform: 'linux' })
  expect(startDesktopSplash('en')).toBeUndefined()
  expect(electron.createWindow).not.toHaveBeenCalled()
})

it('dismisses the splash when the native screen reader activates', () => {
  startDesktopSplash('en')
  electron.accessibility.mockReturnValue(['screenReader'])
  app.emit('accessibility-support-changed', {}, true)
  expect(window.destroy).toHaveBeenCalledOnce()
  expect(app.listenerCount('accessibility-support-changed')).toBe(0)
})

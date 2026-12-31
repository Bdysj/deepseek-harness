/** One Windows output meter per visible workspace, shared by all mounted chat panes. */
import { Worker } from 'node:worker_threads'
import { ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { DESKTOP_IPC, SCHEME } from './ipc.ts'

/** Bind the playback indicator to the owning window. Navigation drops the old document's subscription.
 * @param window - Trusted workspace window.
 * @param runtime - Directory of the packaged native dependencies.
 */
export function bindOutputMeter(window: BrowserWindow, runtime: string): void {
  const contents = window.webContents
  let subscribed = false
  let worker: Worker | undefined
  const stop = () => {
    const current = worker
    if (!current) return
    worker = undefined
    current.postMessage('stop')
    const deadline = setTimeout(() => { void current.terminate() }, 1500)
    deadline.unref()
    current.once('exit', () => { clearTimeout(deadline) })
  }
  const visible = () => !window.isDestroyed() && window.isVisible() && !window.isMinimized()
  const start = () => {
    if (!subscribed || worker || !visible()) return
    try {
      const running = new Worker(new URL('./output-meter-worker.js', import.meta.url), {
        workerData: runtime, resourceLimits: { maxOldGenerationSizeMb: 24, maxYoungGenerationSizeMb: 4 },
      })
      worker = running
      running.on('message', (level: unknown) => {
        if (worker !== running || typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > 32) return
        if (visible() && !contents.isDestroyed()) contents.send(DESKTOP_IPC.outputLevel, level)
      })
      running.once('error', (error) => { console.warn('Output meter unavailable', error) })
      running.once('exit', () => {
        if (worker !== running) return
        worker = undefined
        if (!contents.isDestroyed()) contents.send(DESKTOP_IPC.outputLevel, 0)
      })
    } catch (error) { console.warn('Output meter unavailable', error) }
  }
  const reset = () => { subscribed = false; stop() }
  const subscribe = (event: IpcMainEvent, active: unknown) => {
    if (typeof active !== 'boolean' || event.sender !== contents || contents.isDestroyed()
      || event.senderFrame !== contents.mainFrame || !event.senderFrame.url.startsWith(SCHEME + '://app/')) return
    subscribed = active
    if (active) start()
    else stop()
  }
  ipcMain.on(DESKTOP_IPC.outputWatch, subscribe)
  contents.on('did-navigate', reset)
  contents.on('render-process-gone', reset)
  window.on('hide', stop)
  window.on('minimize', stop)
  window.on('show', start)
  window.on('restore', start)
  window.once('closed', () => {
    ipcMain.removeListener(DESKTOP_IPC.outputWatch, subscribe)
    reset()
  })
}

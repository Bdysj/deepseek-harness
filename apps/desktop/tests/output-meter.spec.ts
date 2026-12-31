/** The workspace owns one optional level stream and releases it with the document. */
import { EventEmitter } from 'node:events'
import { BrowserWindow, ipcMain } from 'electron'
import { expect, it, vi } from 'vitest'
import { DESKTOP_IPC } from '../src/ipc.ts'
import { bindOutputMeter } from '../src/output-meter.ts'

const spawned = vi.hoisted(() => vi.fn<(worker: EventEmitter & { postMessage: (value: string) => void }) => void>())
vi.mock('node:worker_threads', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    Worker: class extends EventEmitter {
      postMessage = vi.fn()
      constructor() {
        super()
        spawned(this)
      }
    },
  }
})

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    ipcMain: new EventEmitter(),
    BrowserWindow: class extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), {
        mainFrame: { url: 'dsh-app://app/index.html' }, isDestroyed: () => false, send: vi.fn(),
      })
      isVisible = vi.fn(() => true)
      isMinimized = vi.fn(() => false)
      isDestroyed = () => false
    },
  }
})

it('accepts only the app frame, ignores stale levels and releases the worker with the window', () => {
  const window = new BrowserWindow()
  const sender = window.webContents
  const watch = (active: boolean, senderFrame = sender.mainFrame) => {
    ipcMain.emit(DESKTOP_IPC.outputWatch, { sender, senderFrame }, active)
  }
  bindOutputMeter(window, 'runtime')
  watch(true, new BrowserWindow().webContents.mainFrame)
  expect(spawned).not.toHaveBeenCalled()
  vi.mocked(window.isVisible).mockReturnValue(false)
  watch(true)
  expect(spawned).not.toHaveBeenCalled()
  vi.mocked(window.isVisible).mockReturnValue(true)
  window.emit('show')
  watch(true)
  expect(spawned).toHaveBeenCalledTimes(1)
  const first = spawned.mock.calls[0]![0]
  first.emit('message', 12)
  first.emit('message', 33)
  first.emit('message', -1)
  first.emit('message', '22')
  window.emit('minimize')
  expect(first.postMessage).toHaveBeenCalledWith('stop')
  window.emit('restore')
  const second = spawned.mock.calls[1]![0]
  first.emit('message', 9)
  first.emit('exit', 0)
  second.emit('message', 17)
  expect(vi.mocked(sender.send).mock.calls).toEqual([[DESKTOP_IPC.outputLevel, 12], [DESKTOP_IPC.outputLevel, 17]])
  sender.emit('did-navigate')
  expect(second.postMessage).toHaveBeenCalledWith('stop')
  second.emit('exit', 0)
  window.emit('show')
  expect(spawned).toHaveBeenCalledTimes(2)
  watch(true)
  const third = spawned.mock.calls[2]![0]
  window.emit('closed')
  expect(third.postMessage).toHaveBeenCalledWith('stop')
  third.emit('exit', 0)
  expect(ipcMain.listenerCount(DESKTOP_IPC.outputWatch)).toBe(0)
})

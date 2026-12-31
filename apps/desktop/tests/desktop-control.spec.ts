/** Desktop control lifecycle across monitors and a non-focused host. */
import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { desktopControlChannel } from '../src/desktop-control.ts'

const fake = vi.hoisted(() => ({
  down: false,
  show: vi.fn(), destroy: vi.fn(), pass: vi.fn(), bounds: vi.fn(), css: vi.fn(),
}))
vi.mock('node:module', () => ({
  createRequire: () => () => ({ load: () => ({ func: () => () => fake.down ? 0x8000 : 0 }) }),
}))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    BrowserWindow: class {
      setIgnoreMouseEvents = fake.pass
      setAlwaysOnTop = vi.fn()
      setVisibleOnAllWorkspaces = vi.fn()
      setBounds = fake.bounds
      showInactive = fake.show
      isDestroyed = () => false
      isVisible = () => true
      destroy = fake.destroy
      loadURL = async (url: string) => { fake.css(decodeURIComponent(url)) }
      webContents = { executeJavaScript: async () => {} }
    },
    screen: Object.assign(new EventEmitter(), {
      getAllDisplays: () => [-1280, 0].map((x, id) => ({ id, bounds: { x, y: 0, width: 1280, height: 800 } })),
    }),
    globalShortcut: { register: () => false },
  }
})

afterEach(() => {
  vi.useRealTimers()
  fake.down = false
  vi.clearAllMocks()
})

function setup() {
  vi.useFakeTimers()
  const send = vi.fn(() => true)
  const child = Object.assign(new EventEmitter(), { send, connected: true, kill: () => true })
  const receive = desktopControlChannel(process.cwd()).attach(child, { fail: vi.fn(), stopping: () => false })
  const update = (active: boolean, glow = true) => receive({ type: 'desktop-control', active, glow })
  const key = (pressed: boolean, ms = 40) => {
    fake.down = pressed
    vi.advanceTimersByTime(ms)
  }
  return { child, send, receive, update, key }
}

it('shows one click-through surface per full display and stops on the first press', async () => {
  const { send, receive, update, key } = setup()
  expect(receive({ type: 'ready' })).toBe(false)
  expect(update(true)).toBe(true)
  update(true)
  await Promise.resolve()
  expect(fake.show).toHaveBeenCalledTimes(2)
  expect(fake.bounds).toHaveBeenCalledWith({ x: -1280, y: 0, width: 1280, height: 800 })
  expect(fake.css).toHaveBeenCalledWith(expect.stringContaining('transparent 10%'))
  expect(fake.pass).toHaveBeenCalledWith(true)
  expect(fake.css).toHaveBeenCalledWith(expect.stringContaining('Deepshit 正在使用你的电脑'))
  key(true, 700)
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'desktop-stop' }, expect.any(Function))
  vi.advanceTimersByTime(500)
  expect(fake.destroy).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('still watches Escape with animations off and drops all listeners on host exit', () => {
  const { child, send, update, key } = setup()
  update(true, false)
  expect(fake.css).toHaveBeenCalledWith(expect.stringContaining('<body class="quiet">'))
  key(true)
  key(false)
  key(true)
  expect(send).toHaveBeenCalledTimes(1)
  update(true, false)
  child.emit('exit')
  expect(vi.getTimerCount()).toBe(0)
})

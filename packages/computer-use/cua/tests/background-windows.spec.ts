/** Minimized windows stay in the background while their controls suffice, and return to the taskbar after the turn. */
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { BackgroundWindows, contentChanged, exposesContent } from '../src/background-windows.ts'
import { chatTools } from '../src/chat-control.ts'
import { NativeError } from '../src/native-client.ts'

const page = '- [w] Window "Chat"\n  - [m] Edit focused valueWritable=true "Message" = "TEXT" patterns=["Value"]\n'
  + '  - [s] Button "Send" patterns=["Invoke"]\n  - [l] List "Log: SENT"'
const frame = '- [w] Window "Chat"\n  - [t] Other "Chat" automationId="TitleBar"\n    - [c] Button "Close" automationId="Close" patterns=["Invoke"]'

const macMenu = '- [b] AXMenuBar\n  - [e] AXMenuBarItem "Edit"'
const macFrame = '- [w] AXWindow "Chat"\n  - [c] AXButton subrole=AXCloseButton\n  - [n] AXButton subrole=AXMinimizeButton\n' + macMenu
const macPage = '- [w] AXWindow "Chat"\n  - [c] AXButton subrole=AXCloseButton\n'
  + '  - [m] AXTextField focused valueWritable=true selectionWritable=true "Message" = "TEXT" selection=[0,0]\n'
  + '  - [s] AXButton "Send"\n  - [l] AXStaticText "Log: SENT"\n' + macMenu

/** A chat window whose application applies input while minimized and, when `frozen`, shows it only after restoration. */
function setup(options: { frozen?: boolean; detached?: boolean; track?: boolean; mac?: boolean; inert?: boolean } = {}) {
  const window = { minimized: true, text: '', sent: 0 }
  let drawn = { text: '', sent: 0 }
  let refusal: string | undefined
  const calls: string[] = []
  const tree = () => {
    if (!window.minimized || !options.frozen) drawn = { text: window.text, sent: window.sent }
    if (window.minimized && options.detached) return options.mac ? macFrame : frame
    return (options.mac ? macPage : page).replace('TEXT', drawn.text).replace('SENT', String(drawn.sent))
  }
  const windows = () => [{
    windowId: '1', appName: 'Chat', title: 'Chat', isOnScreen: !window.minimized, onCurrentSpace: null, isMinimized: window.minimized,
    bounds: window.minimized && !options.mac ? { x: -32000, y: -32000, width: 160, height: 28 } : { x: 0, y: 0, width: 800, height: 600 },
  },
  // WindowServer keeps windows that the application closed or never showed.
  ...options.mac ? [{ windowId: '2', appName: 'Chat', title: '', isOnScreen: false, onCurrentSpace: null,
    bounds: { x: 0, y: 0, width: 500, height: 500 } }] : []]
  let snapshot = 0
  const native = {
    output: { schema: {}, render: () => [] },
    execute(args: unknown) {
      const { method, params } = z.object({ method: z.string(), params: z.record(z.string(), z.unknown()) }).parse(args)
      calls.push(method)
      const reply = () => {
        switch (method) {
          case 'getCapabilities': return { platform: options.mac ? 'macos' : 'windows', systemInput: false, appLevelAccessibility: false, keyboard: ['window'],
            sessionLocked: false, methods: [], browser: false, coordinateSpace: 'screenshot-pixels',
            permissions: { accessibility: true, screenRecording: true } }
          case 'listApps': return [{ id: 'chat', name: 'Chat', isRunning: true, identity: null }]
          case 'getApp': return { appHandle: 'handle', name: 'Chat', running: true }
          case 'listWindows': return windows()
          case 'getState': return { appHandle: 'handle', windowId: '1', snapshotId: `n${++snapshot}`, windows: windows(),
            focusedWindowId: '1', truncated: false, tree: tree() }
          case 'show':
            if (refusal) throw new NativeError(refusal, 'Recent keyboard activity')
            window.minimized = false
            return { dispatched: true, windowId: '1', foregroundChanged: false }
          case 'screenshot':
            if (window.minimized) throw new NativeError('WINDOW_MINIMIZED', 'Cannot capture a minimized window')
            return { data: 'AA==', pixelWidth: 800, pixelHeight: 600 }
          case 'setValue': window.text = String(params.value); return { dispatched: true }
          case 'invoke':
            if (options.inert) return { dispatched: false }
            window.sent++; window.text = ''; return { dispatched: true }
          case 'typeText': window.text += String(params.text); return { dispatched: true }
          case 'click': return { dispatched: true }
          default: throw new Error('Unexpected method ' + method)
        }
      }
      return Promise.resolve().then(reply)
    },
  } as unknown as Parameters<typeof chatTools>[0]
  const minimize = vi.fn(() => { window.minimized = true; return Promise.resolve() })
  const background = new BackgroundWindows(minimize, vi.fn())
  const host = { subprocess: { spawn: vi.fn<SubprocessRuntime['spawn']>() }, timeoutMs: 1000, graceMs: 50 }
  const config = { repaintMs: 1, readbacks: 2, maxChars: 2000, maxClipboardChars: 20_000, maxSteps: 20 }
  const [tool] = chatTools(native, config, undefined, 5, host,
    options.track === false ? undefined : background)
  const agent = { session: { header: {} }, cancel: vi.fn() } as unknown as Agent
  const run = async (args: object) => {
    const execution = { agent, signal: new AbortController().signal } as Parameters<ToolDefinition['execute']>[1]
    return z.record(z.string(), z.unknown()).parse(await tool!.execute(args, execution))
  }
  const count = (method: string) => calls.filter(name => name === method).length
  return { agent, background, minimize, run, count, window, refuse: (code?: string) => { refusal = code },
    observe: () => run({ action: 'observe', app: 'Chat' }) }
}
const id = (view: Record<string, unknown>, name: string) => new RegExp(`\\[(\\w+)\\] \\w+ [^\\n]*"${name}"`, 'u').exec(String(view.tree))![1]!

it('reads, fills and invokes controls of a minimized window without showing it', async () => {
  const f = setup()
  let view = await f.run({ action: 'observe', app: 'Chat', screenshot: true })
  expect(view).toMatchObject({ minimized: true })
  expect(view.imageError).toContain('action=screenshot')
  view = await f.run({ action: 'setValue', snapshot: view.snapshot, element: id(view, 'Message'), text: 'hi' })
  expect(view).toMatchObject({ status: 'verified', minimized: true })
  view = await f.observe()
  // A click on a control with a default action needs no pointer.
  expect(await f.run({ action: 'click', snapshot: view.snapshot, element: id(view, 'Send') })).toMatchObject({ status: 'changed', route: 'background' })
  expect([f.window.sent, f.count('show'), f.count('click')]).toEqual([1, 0, 0])
})

it('works in the only usable macOS window while it is minimized', async () => {
  const f = setup({ mac: true })
  let view = await f.observe()
  expect(view).toMatchObject({ window: '1', minimized: true })
  view = await f.run({ action: 'setValue', snapshot: view.snapshot, element: id(view, 'Message'), text: 'hi' })
  expect(view).toMatchObject({ status: 'verified', minimized: true })
  view = await f.observe()
  expect(await f.run({ action: 'click', snapshot: view.snapshot, element: id(view, 'Send') })).toMatchObject({ status: 'changed' })
  expect([f.window.sent, f.count('show'), f.count('click')]).toEqual([1, 0, 0])
})

it('shows the minimized macOS window when the clicked control has no default action', async () => {
  const f = setup({ mac: true, inert: true })
  const view = await f.observe()
  expect(await f.run({ action: 'click', snapshot: view.snapshot, element: id(view, 'Send') }))
    .toMatchObject({ status: 'refreshed', reason: 'WINDOW_RESTORED', dispatched: false })
  expect([f.count('show'), f.count('click')]).toEqual([1, 0])
})

it('restores a frozen window to confirm one send instead of repeating it, then returns it to the taskbar', async () => {
  const f = setup({ frozen: true })
  const view = await f.observe()
  const sent = await f.run({ action: 'invoke', snapshot: view.snapshot, element: id(view, 'Send'), expect: 'Log: 1' })
  expect(sent).toMatchObject({ status: 'verified', restored: true })
  expect([f.window.sent, f.count('show')]).toEqual([1, 1])
  await f.background.settle(f.agent, Promise.resolve())
  expect(f.minimize).toHaveBeenCalledExactlyOnceWith(f.agent, { appHandle: 'handle', windowId: '1', stops: true })
  expect(f.window.minimized).toBe(true)
})

it.each([
  ['its application detached the content', { detached: true }, { action: 'observe' }],
  ['a macOS application keeps only its menu bar and window buttons', { mac: true, detached: true }, { action: 'observe' }],
  ['the requested control is missing', {}, { action: 'observe', find: 'Attachment' }],
  ['the step needs pixels', {}, { action: 'screenshot' }],
])('restores a minimized window when %s', async (_reason, options, args) => {
  const f = setup(options)
  const view = await f.run({ app: 'Chat', ...args })
  expect(view).toMatchObject({ restored: true })
  expect(view).not.toHaveProperty('minimized')
  expect(f.count('show')).toBe(1)
})

it('sends no keyboard input to a minimized window and returns a view to act on', async () => {
  const f = setup()
  const view = await f.observe()
  const shown = await f.run({ action: 'type', snapshot: view.snapshot, text: 'hi' })
  expect(shown).toMatchObject({ status: 'refreshed', reason: 'WINDOW_RESTORED', dispatched: false })
  expect(f.window.text).toBe('')
  expect(await f.run({ action: 'type', snapshot: shown.snapshot, text: 'hi' })).toMatchObject({ status: 'verified' })
  expect(f.count('typeText')).toBe(1)
})

it('pauses when the user minimizes the restored window again and continues only with consent', async () => {
  const f = setup()
  const view = await f.run({ action: 'screenshot', app: 'Chat' })
  f.window.minimized = true
  const send = { action: 'invoke', snapshot: view.snapshot, element: id(view, 'Send') }
  expect(await f.run(send)).toMatchObject({ status: 'paused', dispatched: false })
  expect(await f.observe()).toMatchObject({ status: 'paused' })
  expect(f.window.sent).toBe(0)
  const resumed = await f.run({ action: 'observe', app: 'Chat', resume: true })
  expect(resumed).toMatchObject({ minimized: true })
  await f.run({ ...send, snapshot: resumed.snapshot, element: id(resumed, 'Send') })
  expect(f.window.sent).toBe(1)
})

it('reports sent input as unknown when restoration for its confirmation is refused', async () => {
  const f = setup({ frozen: true })
  const view = await f.observe()
  f.refuse('USER_ACTIVE')
  expect(await f.run({ action: 'invoke', snapshot: view.snapshot, element: id(view, 'Send') }))
    .toMatchObject({ status: 'unknown', dispatched: true, reason: 'USER_ACTIVE' })
  expect(f.window.sent).toBe(1)
  await f.background.settle(f.agent, Promise.resolve())
  expect(f.minimize).not.toHaveBeenCalled()
})

it('keeps the controls when a provider without restoration cannot capture a minimized window', async () => {
  const f = setup({ track: false })
  const view = await f.run({ action: 'screenshot', app: 'Chat' })
  expect(view.imageError).toBeTruthy()
  expect(view.tree).toContain('Send')
  expect(f.count('show')).toBe(0)
})

it('waits for the ended turn before minimizing, blocks the next turn meanwhile and reports failures', async () => {
  const order: string[] = []
  const idle = Promise.withResolvers<undefined>()
  const report = vi.fn()
  const agent = {} as Agent
  const windows = new BackgroundWindows((_agent, { windowId }) => {
    order.push(windowId)
    return windowId === '1' ? Promise.reject(new Error('gone')) : Promise.resolve()
  }, report)
  const handle = 'handle' as Parameters<BackgroundWindows['add']>[1]['appHandle']
  windows.add(agent, { appHandle: handle, windowId: '1' })
  windows.add(agent, { appHandle: handle, windowId: '2' })
  const settled = windows.settle(agent, idle.promise)
  const next = windows.ready(agent).then(() => { order.push('next turn') })
  expect(windows.stops(agent, '1')).toBe(false)
  await Promise.resolve()
  expect(order).toEqual([])
  idle.resolve(undefined)
  await Promise.all([settled, next])
  expect(order).toEqual(['1', '2', 'next turn'])
  expect(report).toHaveBeenCalledOnce()
  await windows.settle(agent, Promise.resolve())
  windows.resume(agent)
  expect(order).toHaveLength(3)
})

it('separates window frame controls and focus changes from content', () => {
  expect(exposesContent(frame)).toBe(false)
  expect(exposesContent(page)).toBe(true)
  expect(exposesContent(macFrame)).toBe(false)
  expect(exposesContent(macPage)).toBe(true)
  expect(contentChanged(page, page.replace(' focused', ''))).toBe(false)
  expect(contentChanged(page, page.replace('SENT', '1'))).toBe(true)
  expect(contentChanged(macPage, macPage.replace('selection=[0,0]', 'selection=[0,2] selectedText="a\\""'))).toBe(false)
})

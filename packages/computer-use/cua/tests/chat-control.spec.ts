/** Chat actions run through real tool admission with a deterministic desktop and conversation model. */
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, LlmAdapter, type GenerateOptions, type LlmResolvedModelInfo, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, onTestFinished, vi } from 'vitest'
import { z } from 'zod'
import { desktopTarget } from '../src/desktop-targets.ts'
import { chatTools, type ChatHost, type HostRequest } from '../src/chat-control.ts'
import { NativeError } from '../src/native-client.ts'
import { fieldValue, replacedSelection } from '../src/readback.ts'
import { SystemInputControl } from '../src/system-input.ts'

vi.mock('../src/desktop-targets.ts', () => ({ desktopTarget: vi.fn() }))

class ChatAdapter extends LlmAdapter {
  readonly models: string[] = []
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return { provider, id: model, name: model, inputModalities: ['text'] }
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.models.push(options.model)
    const step = this.models.length
    if (step > 2) {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Saved draft' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    const name = 'deepshit_computer_use'
    const args = step === 1 ? { action: 'observe', app: 'Editor', screenshot: true } : { snapshot: 's1', action: 'setValue', element: 'e1', text: 'draft' }
    yield { type: 'block-start', index: 0, blockType: 'tool-call' }
    yield { type: 'block-end', index: 0, block: {
      type: 'tool-call', id: brandString<ToolCallId>(`call-${step}`), name, arguments: JSON.stringify(args),
    } }
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
  }
}

async function setup(platform = 'windows', system = false, services: Partial<ChatHost> = {}) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  const adapter = new ChatAdapter()
  ctx.llm.registerAdapter(['test'], adapter)
  const { agent } = await ctx.agents.create({
    sessionId: brandString<SessionId>('native-chat'), agentOptions: { provider: 'test', model: 'chosen-model' },
  })
  const calls: { method: string; params: Record<string, unknown>; activationWindow?: string | undefined; region?: HostRequest['region'] }[] = []
  const window = {
    appName: 'Editor', windowId: '1', isOnScreen: true, onCurrentSpace: true, title: 'Draft',
    bounds: { x: 0, y: 0, width: 160, height: 100 },
  }
  const behavior = { focus: '1', windows: [window], fail: '', locked: false, lost: false, notepad: false, browser: false, added: false, tree: '', visual: false, pixels: 'AA==', opened: false, menus: '', chosen: '', expanded: new Array<string>(), popups: {} as Record<string, string> }
  let snapshot = 0
  let value = ''
  const native = {
    output: { schema: {}, render: () => [] },
    async execute(args: unknown, _execution: object, host?: HostRequest) {
      const { method, params } = z.object({ method: z.string(), params: z.record(z.string(), z.unknown()) }).parse(args)
      calls.push({ method, params, ...host })
      switch (method) {
        case 'getCapabilities': return {
          platform, systemInput: system, appLevelAccessibility: platform === 'macos', keyboard: ['app'], sessionLocked: behavior.locked,
          methods: [], browser: false, coordinateSpace: 'screenshot-pixels', permissions: { accessibility: true, screenRecording: true },
        }
        case 'listApps':
          if (behavior.browser) return ['a', 'b'].map(id => ({ id, name: 'chrome', isRunning: true, identity: null }))
          if (behavior.notepad) return [{ id: 'notepad', name: 'notepad', isRunning: true, identity: null }]
          return [{ id: 'app', name: 'Editor', isRunning: true, identity: null }]
        case 'getApp': return { appHandle: 'handle', name: 'Editor', running: true }
        case 'listWindows': return behavior.windows
        case 'getState':
          if (behavior.lost) throw new NativeError('WINDOW_CHANGED', 'Target closed')
          if (params.includeMenus) {
            return { appHandle: 'handle', windowId: '1', snapshotId: `s${++snapshot}`, windows: behavior.windows,
              focusedWindowId: behavior.focus, truncated: false,
              tree: `- [a] Edit "Title"\n${behavior.menus}${behavior.expanded.map(id => behavior.popups[id]).join('')}` }
          }
          return {
            appHandle: 'handle', windowId: '1', snapshotId: `s${++snapshot}`, windows: behavior.windows,
            focusedWindowId: behavior.focus, truncated: false,
            tree: behavior.tree ? behavior.tree.replace('EMPTY', value) + (behavior.opened ? '\n  - [t] MenuItem "标记"' : '')
              : behavior.browser ? '- [1] Edit "Address bar" = "example.com/maps"'
                : behavior.notepad
                  ? '- [a] TabItem selected=false\n- [b] Button "New" automationId="AddButton" patterns=["Invoke"]\n'
                  + (behavior.added ? '- [c] TabItem selected=true\n' : '')
                  + '- [d] Document valueWritable=true "Draft" = ' + JSON.stringify(behavior.added ? value : 'private note')
                  : '- [a] Edit focused "Title" = ' + JSON.stringify(value),
          }
        case 'screenshot':
          if (behavior.visual) return { data: behavior.pixels, pixelWidth: 160, pixelHeight: 100 }
          throw new NativeError('MODEL_DOES_NOT_SUPPORT_IMAGES', 'Text only')
        case 'setValue': value = String(params.value); return { dispatched: true }
        case 'mouseMove':
          behavior.opened = true
          return { dispatched: true, systemPointerMoved: false, hoverRoute: 'window-message' }
        case 'activate':
          if (behavior.fail === 'FOREGROUND_DENIED') throw new NativeError(behavior.fail, 'Not in front')
          return { dispatched: true }
        case 'findApps': return [{ id: 'com.example.viewer', identity: null, displayName: 'Viewer', isRunning: false }]
        case 'listActions': return platform === 'macos' ? ['Window.AXFocused.Set'] : ['Value.SetValue', 'Element.SetFocus']
        case 'performAction':
          if (params.action === 'ExpandCollapse.Expand') { behavior.expanded.push(String(params.elementId)); return { dispatched: true } }
          if (params.action === 'ExpandCollapse.Collapse') { behavior.expanded = []; return { dispatched: true } }
          behavior.tree = behavior.tree.replace('AXTextField "Name"', 'AXTextField focused "Name"')
          return { dispatched: true }
        case 'invoke':
          if (behavior.menus) behavior.chosen = String(params.elementId)
          if (behavior.notepad) behavior.added = true
          return { dispatched: true }
        case 'click':
        case 'drag':
        case 'scroll':
        case 'type':
        case 'pressKey':
          if (behavior.fail && !params.useSystemInput) throw new NativeError(behavior.fail, 'Refused')
          return { dispatched: true }
        default: throw new Error('Unexpected method ' + method)
      }
    },
  }
  const control = system ? new SystemInputControl(ctx, false) : undefined
  const tools = chatTools(native, { repaintMs: 1, readbacks: 2, maxChars: 256, maxClipboardChars: 20, maxSteps: 4 }, control, 5, {
    subprocess: { spawn: vi.fn() }, timeoutMs: 1000, graceMs: 50, ...services,
  })
  for (const tool of tools) ctx.effect(() => ctx.tools.register(tool))
  let sequence = 0
  async function call(name: string, args: object) {
    const batch = await ctx.tools.execute({ agent, signal: new AbortController().signal, calls: [{
      type: 'tool-call', name, id: brandString<ToolCallId>(`tool-${++sequence}`), arguments: JSON.stringify(args),
    }] })
    return batch.results[0]!.result
  }
  const observe = () => call('deepshit_computer_use', { action: 'observe', app: 'Editor', window: '1' })
  const act = (args: object) => call('deepshit_computer_use', { snapshot: 's1', ...args })
  return { definition: () => tools[0], agent, adapter, calls, observe, act, behavior, window, run: (args: object) => call('deepshit_computer_use', args) }
}

it('records the text-only chat tool results under the selected model', async () => {
  const { agent, adapter } = await setup()
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Write draft in Editor' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  expect(adapter.models).toEqual(['chosen-model', 'chosen-model', 'chosen-model'])
  const results = agent.session.deriveMessages().filter(m => m.role === 'tool')
  expect(results.map(m => m.content)).toMatchInlineSnapshot(`
    [
      [
        {
          "text": "{"app":"Editor","platform":"windows","systemInput":false,"snapshot":"s1","window":"1","title":"Draft","tree":"- [e1] Edit focused \\"Title\\" = \\"\\"","filtered":false,"truncated":false,"unreadable":false,"imageError":"MODEL_DOES_NOT_SUPPORT_IMAGES: Text only"}",
          "type": "text",
        },
      ],
      [
        {
          "text": "{"status":"verified","route":"background","dispatched":true,"snapshot":"s2","window":"1","title":"Draft","tree":"- [e1] Edit focused \\"Title\\" = \\"draft\\"","delta":true,"filtered":false,"truncated":false,"unreadable":false}",
          "type": "text",
        },
      ],
    ]
  `)
})

it('refuses stale geometry, consumed snapshots and pixel input without a delivered image', async () => {
  const f = await setup()
  await f.observe()
  expect((await f.act({ action: 'click', x: 1, y: 1 })).isError).toBe(true)
  f.window.bounds.width++
  expect((await f.act({ action: 'invoke', element: 'e1' })).value).toMatchObject({ status: 'refreshed', snapshot: 's2' })
  f.window.bounds.width--
  expect((await f.act({ action: 'invoke', element: 'e1' })).isError).toBe(true)
  expect(f.calls.some(c => c.method === 'invoke' || c.method === 'click')).toBe(false)
})

it('activates only the observed Windows window for a refused background click', async () => {
  const f = await setup('windows', true)
  f.behavior.windows.push({ ...f.window, windowId: '2', title: 'Other' })
  await f.observe()
  f.behavior.fail = 'FOREGROUND_REQUIRED'
  const result = await f.act({ action: 'click', element: 'e1' })
  expect(result.value).toMatchObject({ status: 'unverified', route: 'foreground' })
  expect(f.calls.filter(c => c.method === 'activate').map(c => c.activationWindow)).toEqual(['1'])
  expect(f.calls.filter(c => c.method === 'click').map(c => c.params.useSystemInput)).toEqual([undefined, true])
})

it('keeps uncertain input single-shot and respects disabled system input and lock state', async () => {
  const f = await setup()
  await f.observe()
  expect((await f.act({ action: 'key', key: 'Tab', foreground: true })).isError).toBe(true)
  await f.observe()
  f.behavior.lost = true
  expect((await f.act({ snapshot: 's2', action: 'invoke', element: 'e1' })).value).toMatchObject({ status: 'unknown' })
  f.behavior.locked = true
  expect(JSON.stringify((await f.observe()).content)).toContain('SESSION_LOCKED')
  expect(f.calls.filter(c => ['invoke', 'activate', 'pressKey'].includes(c.method)).map(c => c.method)).toEqual(['invoke'])
})

it('directs macOS keys to the application only while its selected window still has focus', async () => {
  const f = await setup('macos')
  f.behavior.windows.push({ ...f.window, windowId: '2', title: 'Other' })
  await f.observe()
  f.behavior.focus = '2'
  expect((await f.act({ action: 'key', key: 't', modifiers: ['command'] })).isError).toBe(true)
  f.behavior.focus = '1'
  await f.observe()
  expect((await f.act({ snapshot: 's2', action: 'key', key: 't', modifiers: ['command'] })).isError).toBe(false)
  expect(f.calls.filter(c => c.method === 'pressKey').map(c => c.params)).toEqual([
    { appHandle: 'handle', key: 't', modifiers: ['command'] },
  ])
})

it('checks insertion and replacement against the original control, selection and line endings', () => {
  expect(fieldValue('- [1] Edit focused "Title" = "A😀B" selection=[1,2]')).toEqual({ id: '1', value: 'A😀B', selected: '😀' })
  expect(fieldValue('- [7] AXTextField focused valueWritable=true "Name" value=""')).toEqual({ id: '7', value: '', selected: '' })
  expect(replacedSelection('A😀B\r', '😀', '猫\n', 'A猫\r\nB\r')).toBe(true)
  expect(replacedSelection('aba', '', 'a', 'aaba')).toBe(true)
  expect(replacedSelection('abc', 'b', 'X', 'abX')).toBe(false)
  expect(replacedSelection('abc', 'ab', 'ab', 'abc')).toBe(false)
  expect(replacedSelection('a', 'ab', 'cd', 'd')).toBe(false)
})

it('accepts moved windows, uses compact element references and waits locally', async () => {
  const f = await setup()
  await f.observe()
  f.window.bounds.x += 20
  const batch = await f.act({ action: 'fill_form', fields: [{ element: 'e1', text: 'draft' }] })
  expect(batch.value).toMatchObject({ status: 'verified', completed: 1, delta: true })
  const wait = await f.act({ action: 'wait_for', snapshot: 's2', find: 'draft' })
  expect(wait.value).toMatchObject({ found: true, snapshot: 's3' })
  expect(f.calls.filter(c => c.method === 'setValue')).toHaveLength(1)
})

it('uses one system dispatch even with two browser profiles and verifies the requested address', async () => {
  const f = await setup()
  f.behavior.browser = true
  const launch = vi.mocked(desktopTarget)
  launch.mockReset().mockResolvedValueOnce({ status: 'handler', path: 'chrome', matches: [] })
    .mockResolvedValueOnce({ status: 'dispatched', matches: [] })
  const result = await f.run({ action: 'open_url', url: 'https://example.com/maps' })
  expect(result.value).toMatchObject({ status: 'verified', addressMatched: true, systemDefault: true })
  expect(launch.mock.calls[1]?.[1]).toEqual({ action: 'open_url', url: 'https://example.com/maps', handler: 'chrome', app: undefined })
  expect(launch).toHaveBeenCalledTimes(2)
})

it('reports a visible app separately from a denied foreground request', async () => {
  const f = await setup()
  f.behavior.fail = 'FOREGROUND_DENIED'
  expect((await f.run({ action: 'open_app', app: 'Editor' })).value).toMatchObject({
    status: 'opened', visible: true, focused: false, backgroundAvailable: true,
  })
})

it('binds omitted snapshots to the current element only and checks redundant app and window', async () => {
  const f = await setup()
  await f.observe()
  const args = { action: 'setValue', element: 'e1', text: 'draft', app: 'Editor' }
  expect((await f.run({ ...args, window: '2' })).isError).toBe(true)
  expect((await f.run({ ...args, window: '1' })).value).toMatchObject({ status: 'verified' })
  expect(f.calls.filter(c => c.method === 'setValue')).toHaveLength(1)
})

it('creates a new blank tab before one verified write without returning prior document contents', async () => {
  const f = await setup()
  f.behavior.notepad = true
  const result = await f.run({ action: 'new_draft', text: 'class Example {}' })
  expect(result.value).toMatchObject({ status: 'verified', saved: false, route: 'background' })
  expect(JSON.stringify(result)).not.toContain('private note')
  expect(f.calls.filter(c => ['invoke', 'setValue'].includes(c.method)).map(c => c.params.elementId)).toEqual(['b', 'd'])
})

it('surfaces page search before a long browser toolbar, observes a menu and checks its outcome', async () => {
  const f = await setup()
  f.behavior.tree = '- [1] Edit "Address bar" = "maps"\n' + '  - [2] Button "Tab"\n'.repeat(40)
    + '- [3] Document "Map"\n  - [4] Edit focused "搜地点" = "EMPTY"\n  - [5] Button "工具箱"'
  const view = await f.observe()
  expect(view.value).toMatchObject({ tree: expect.stringContaining('[e1] Edit focused "搜地点"') as string, filtered: true })
  const hover = await f.act({ action: 'hover', element: 'e2', expect: '标记' })
  expect(hover.value).toMatchObject({ status: 'verified', expectedVisible: true, tree: expect.stringContaining('标记') as string })
  expect((await f.run({ action: 'verify', find: '已保存' })).value).toMatchObject({ found: false })
  expect(f.calls.some(c => c.params.useSystemInput)).toBe(false)
})

it('submits a focused page search once without mistaking the query for a result', async () => {
  const f = await setup()
  f.behavior.tree = '- [a] Edit focused "搜索" = "EMPTY"'
  await f.observe()
  const result = await f.act({ action: 'search', element: 'e1', text: 'School', expect: 'School' })
  expect(result.value).toMatchObject({ submitted: true, status: 'unverified' })
  expect(f.calls.filter(c => c.method === 'pressKey')).toHaveLength(1)
  f.behavior.tree = '- [a] Edit "搜索" = "EMPTY"'
  await f.observe()
  const unfocused = await f.run({ action: 'search', element: 'e1', text: 'Station' })
  expect(unfocused.value).toMatchObject({ submitted: false })
  expect(f.calls.filter(c => c.method === 'pressKey')).toHaveLength(1)
})

it('refreshes changed views and suppresses repeated uncertain clicks on a canvas', async () => {
  const f = await setup()
  f.behavior.visual = true
  await f.run({ action: 'screenshot', app: 'Editor' })
  const click = { action: 'click', x: 30, y: 40, screenshot: true }
  f.behavior.tree = '- [a] Document "Map"'
  expect((await f.run(click)).value).toMatchObject({ status: 'refreshed', dispatched: false })
  f.behavior.pixels = 'AQ=='
  expect((await f.run(click)).value).toMatchObject({ status: 'refreshed', dispatched: false })
  expect((await f.run(click)).value).toMatchObject({ status: 'unverified', dispatched: true })
  expect((await f.run({ ...click, y: 43 })).value).toMatchObject({ status: 'unverified', dispatched: false })
  expect(f.calls.filter(c => c.method === 'click')).toHaveLength(1)
})

it('keeps page controls after typing and accepts a read-only refresh with a snapshot', async () => {
  const f = await setup()
  f.behavior.tree = '- [1] Edit "Address bar" = "maps"\n- [2] Document "Map"\n'
    + '  - [a] Edit focused "搜索" = "EMPTY"\n  - [b] Button "搜索"'
  await f.observe()
  const changed = await f.act({ action: 'setValue', element: 'e1', text: 'School' })
  expect(changed.value).toMatchObject({ tree: expect.stringContaining('[e2] Button') as string, includesControls: true })
  const refresh = await f.run({ action: 'observe', snapshot: 's2' })
  expect(refresh.value).toMatchObject({ snapshot: 's3', tree: expect.stringContaining('School') as string })
  expect(f.calls.filter(c => c.method === 'getApp')).toHaveLength(1)
  expect((await f.run({ action: 'observe', app: 'Editor', snapshot: 's3' })).value).toMatchObject({ snapshot: 's4' })
})

it('retains the map location when a menu changes, without resending unrelated browser tabs', async () => {
  const f = await setup()
  f.behavior.tree = '- [1] Edit "Address bar" = "maps"\n- [2] Document "Map"\n'
    + '  - [a] Button "工具箱"\n  - [b] Button "学校 地图位置"\n  - [c] Text "请点击地图添加标记"'
  await f.observe()
  const view = await f.act({ action: 'hover', element: 'e1' })
  expect(view.value).toMatchObject({ tree: expect.stringContaining('学校 地图位置') as string })
  expect(JSON.stringify(view.value)).not.toContain('Address bar')
})

it('sends button, count, modifiers, drag end and horizontal scrolling to the native operations', async () => {
  const f = await setup('macos', true)
  f.behavior.visual = true
  const at = async (args: object) => {
    const view = z.object({ snapshot: z.string() }).parse((await f.run({ action: 'screenshot', app: 'Editor' })).value)
    return f.run({ snapshot: view.snapshot, ...args })
  }
  await at({ action: 'click', x: 1, y: 2, button: 'right', modifiers: ['command'] })
  await at({ action: 'click', x: 50, y: 2, count: 2 })
  await at({ action: 'drag', x: 1, y: 2, toX: 30, toY: 40, foreground: true })
  await at({ action: 'scroll', x: 1, y: 2, columns: -3 })
  expect(f.calls.filter(c => ['click', 'drag', 'scroll'].includes(c.method)).map(({ method, params: { appHandle: _a, windowId: _w, snapshotId: _s, ...params } }) => ({ method, ...params })))
    .toEqual([
      { method: 'click', x: 1, y: 2, mouseButton: 'right', modifiers: ['command'] },
      { method: 'click', x: 50, y: 2, clickCount: 2 },
      { method: 'drag', fromX: 1, fromY: 2, toX: 30, toY: 40, useSystemInput: true },
      { method: 'scroll', x: 1, y: 2, deltaLinesX: -3, deltaLinesY: 0 },
    ])
  expect((await at({ action: 'click', x: 1, y: 2, button: 'right', count: 2 })).isError).toBe(true)
  expect((await at({ action: 'drag', x: 1, y: 2 })).isError).toBe(true)
})

it('lists application menus and chooses one command through its full path', async () => {
  const f = await setup('macos')
  f.behavior.menus = '- [b] AXMenuBar\n  - [1] AXMenuBarItem "Apple"\n    - [2] AXMenu\n      - [3] AXMenuItem "Recent secret"\n'
    + '  - [4] AXMenuBarItem "File"\n    - [5] AXMenu\n      - [6] AXMenuItem "Save As…"\n      - AXMenuItem disabled "Revert"'
  await f.observe()
  expect((await f.run({ action: 'menu' })).value).toEqual({ status: 'listed', menu: [], items: [{ title: 'File', submenu: true }], truncated: false })
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['file'] })).value).toMatchObject({ status: 'listed', items: ['Save As…', { title: 'Revert', disabled: true }] })
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File', 'Print'] })).value).toMatchObject({ status: 'not_found', missing: 'Print' })
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File', 'Revert'] })).value).toMatchObject({ status: 'disabled' })
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['Apple'] })).value).toMatchObject({ status: 'not_found' })
  expect(f.behavior.chosen).toBe('')
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File', 'save as...'] })).value).toMatchObject({ status: 'unverified', dispatched: true })
  expect(f.calls.filter(c => c.method === 'invoke').map(c => c.params.elementId)).toEqual(['6'])
})

it('enlarges part of the latest screenshot and keeps that screenshot current', async () => {
  const f = await setup()
  f.behavior.visual = true
  await f.observe()
  expect((await f.run({ action: 'zoom', x: 0, y: 0, toX: 10, toY: 10 })).isError).toBe(true)
  await f.run({ action: 'screenshot', app: 'Editor' })
  expect((await f.run({ action: 'zoom', snapshot: 's2', x: 1, y: 2, toX: 30, toY: 40 })).value).toMatchObject({ snapshot: 's2' })
  expect(f.calls.filter(c => c.region).map(c => [c.method, c.region])).toEqual([['screenshot', { x: 1, y: 2, toX: 30, toY: 40 }]])
  expect((await f.run({ action: 'click', snapshot: 's2', x: 5, y: 5 })).value).toMatchObject({ dispatched: true })
})

it('focuses a control and reports whether the focus moved', async () => {
  const f = await setup('macos')
  f.behavior.tree = '- [1] AXTextField "Name"\n- [2] AXTextField "Title"'
  await f.observe()
  expect((await f.act({ action: 'focus', element: 'e1' })).value).toMatchObject({ status: 'verified', dispatched: true })
  expect(f.calls.find(c => c.method === 'performAction')?.params).toMatchObject({ elementId: '1', action: 'Window.AXFocused.Set', argument: true })
  expect((await f.run({ action: 'focus', element: 'e2' })).value).toMatchObject({ status: 'unverified' })
})

it('focuses a Windows control without an argument', async () => {
  const f = await setup()
  f.behavior.tree = '- [1] AXTextField "Name"'
  await f.observe()
  expect((await f.act({ action: 'focus', element: 'e1' })).value).toMatchObject({ status: 'verified', dispatched: true })
  const params = f.calls.find(c => c.method === 'performAction')?.params
  expect(params).toMatchObject({ elementId: '1', action: 'Element.SetFocus' })
  expect(params).not.toHaveProperty('argument')
})

it('runs steps in order, stops at the first failure and refuses nested or oversized batches', async () => {
  const f = await setup()
  await f.observe()
  const write = (text: string) => ({ action: 'setValue', element: 'e1', text })
  expect((await f.act({ action: 'batch', steps: [write('a'), write('b'), { action: 'wait_for', find: '"b"' }] })).value)
    .toMatchObject({ status: 'done', completed: 3, steps: [{ status: 'verified' }, { status: 'verified' }, { status: 'done' }] })
  const stopped = await f.run({ action: 'batch', steps: [write('c'), { action: 'verify', find: 'missing' }, write('d')] })
  expect(stopped.value).toMatchObject({ status: 'stopped', completed: 1, remaining: 2, reason: 'Step 2 (verify) ended as not_found.' })
  expect(f.calls.filter(c => c.method === 'setValue').map(c => c.params.value)).toEqual(['a', 'b', 'c'])
  for (const steps of [[], [{ action: 'batch', steps: [] }], [{ action: 'stop' }], [{ action: 'read_clipboard' }], Array(5).fill(write('e'))]) {
    expect((await f.run({ action: 'batch', steps })).isError).toBe(true)
  }
  expect(f.calls.filter(c => c.method === 'setValue')).toHaveLength(3)
})

it('searches installed applications by name and adds access decisions', async () => {
  const f = await setup('macos', false, { decisions: async () => ({ allowed: ['Editor'], denied: ['Vault'] }) })
  expect((await f.run({ action: 'list_apps' })).value).toMatchObject({ running: [{ name: 'Editor' }], allowed: ['Editor'], denied: ['Vault'] })
  expect((await f.run({ action: 'list_apps', name: 'view' })).value).toMatchObject({ running: [], installed: [{ name: 'Viewer', id: 'com.example.viewer' }] })
})

it('reads and writes the clipboard only after the session decision, within the configured length', async () => {
  const require = vi.fn(async () => {})
  const f = await setup('macos', false, { clipboard: { require } })
  const launch = vi.mocked(desktopTarget)
  launch.mockReset().mockResolvedValueOnce({ status: 'read', matches: [], text: 'copied', characters: 9 })
  expect((await f.run({ action: 'read_clipboard' })).value).toMatchObject({ status: 'read', text: 'copied', truncated: true })
  expect((await f.run({ action: 'write_clipboard', text: 'x'.repeat(21) })).isError).toBe(true)
  require.mockRejectedValueOnce(new NativeError('CLIPBOARD_DENIED', 'Declined'))
  expect((await f.run({ action: 'write_clipboard', text: 'note' })).isError).toBe(true)
  expect(launch).toHaveBeenCalledTimes(1)
})

it('describes only the actions that this computer and configuration can run', async () => {
  const describe = async (...args: Parameters<typeof setup>) => {
    const f = await setup(...args)
    const field = z.object({ enum: z.array(z.string()).optional() })
    const schema = z.object({ parameters: z.object({ properties: z.record(z.string(), field) }) }).parse(f.definition())
    return { actions: schema.parameters.properties.action?.enum ?? [], fields: Object.keys(schema.parameters.properties) }
  }
  const limited = await describe()
  expect(limited.actions).not.toEqual(expect.arrayContaining(['screen']))
  expect(limited.actions).not.toEqual(expect.arrayContaining(['read_clipboard']))
  expect(limited.fields).not.toEqual(expect.arrayContaining(['foreground']))
  const full = await describe('macos', true, { clipboard: { require: async () => {} }, captureDisplay: async () => ({ displays: [] }) })
  expect(full.actions).toEqual(expect.arrayContaining(['screen', 'read_clipboard', 'write_clipboard', 'menu', 'batch', 'drag']))
  expect(full.fields).toEqual(expect.arrayContaining(['foreground', 'display']))
  expect(new Set(full.actions).size).toBe(full.actions.length)
})

it('accepts the requested and the reported application name for the same view', async () => {
  const f = await setup()
  f.window.appName = '编辑器'
  await f.observe()
  expect((await f.run({ action: 'setValue', element: 'e1', text: 'a', app: '编辑器' })).value).toMatchObject({ status: 'verified' })
  expect((await f.run({ action: 'batch', app: '编辑器', steps: [{ action: 'setValue', element: 'e1', text: 'b' }] })).value).toMatchObject({ status: 'done' })
  expect((await f.run({ action: 'setValue', element: 'e1', text: 'c', app: 'Viewer' })).isError).toBe(true)
  expect(f.calls.filter(c => c.method === 'getApp')).toHaveLength(1)
})

it('chooses a menu command in the foreground, only for the focused window', async () => {
  const f = await setup('macos', true)
  f.behavior.menus = '- [b] AXMenuBar\n  - [4] AXMenuBarItem "Edit"\n    - [5] AXMenu\n      - [6] AXMenuItem "Copy"'
  f.behavior.windows.push({ ...f.window, windowId: '2', title: 'Other' })
  await f.observe()
  f.behavior.focus = '2'
  const copy = { action: 'menu', app: 'Editor', menu: ['Edit', 'Copy'] }
  expect((await f.run({ ...copy, window: '1' })).value).toMatchObject({ status: 'other_window', dispatched: false, focused: { window: '2' } })
  expect((await f.run({ ...copy, window: '9' })).isError).toBe(true)
  f.behavior.focus = '1'
  expect((await f.run({ ...copy, window: '1', foreground: true })).value).toMatchObject({ dispatched: true })
  expect(f.calls.filter(c => ['activate', 'invoke'].includes(c.method)).map(c => c.method)).toEqual(['activate', 'invoke'])
})

it('opens a Windows submenu to list it, closes it afterwards and chooses a nested command', async () => {
  const f = await setup()
  f.behavior.menus = '- [b] MenuBar automationId="MenuBar"\n  - [4] MenuItem expanded=false "File" automationId="File"\n'
  f.behavior.popups = {
    4: '- [p] Menu\n  - [5] MenuItem "New"\n  - [6] MenuItem expanded=false "Recent"\n',
    6: '- [q] Menu\n  - [7] MenuItem "New"\n',
  }
  const expansions = () => f.calls.filter(c => c.method === 'performAction').map(c => [c.params.elementId, c.params.action])
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File'] })).value)
    .toMatchObject({ status: 'listed', items: ['New', { title: 'Recent', submenu: true }] })
  expect(expansions()).toEqual([['4', 'ExpandCollapse.Expand'], ['4', 'ExpandCollapse.Collapse']])
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File', 'Missing'] })).value).toMatchObject({ status: 'not_found', missing: 'Missing' })
  expect(f.behavior.expanded).toEqual([])
  expect(f.calls.some(c => c.method === 'invoke')).toBe(false)
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['File', 'Recent', 'New'] })).value).toMatchObject({ dispatched: true })
  expect(f.behavior.chosen).toBe('7')
})

it('reads the menus of a minimized macOS window from the application', async () => {
  const f = await setup('macos')
  f.behavior.menus = '- [b] AXMenuBar\n  - [4] AXMenuBarItem "View"\n    - [5] AXMenu\n      - [6] AXMenuItem "Zoom"'
  Object.assign(f.window, { isMinimized: true, isOnScreen: false })
  expect((await f.run({ action: 'menu', app: 'Editor', menu: ['View', 'Zoom'] })).value).toMatchObject({ dispatched: true })
  expect(f.calls.filter(c => c.params.includeMenus || c.method === 'invoke').map(c => c.params.windowId)).toEqual([undefined, undefined, undefined])
})

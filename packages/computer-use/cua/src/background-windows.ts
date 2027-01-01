/** Windows that chat control restores for one turn and returns to the taskbar when the turn ends. */
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CuaAppHandle } from './types.ts'

/** A window on the Agent's native connection. */
export interface RestoredWindow {
  readonly appHandle: CuaAppHandle
  readonly windowId: string
}

const rowType = /^\s*- \[[^\]]+\] (\w+)/u
const frameControls = [
  /automationId="(?:TitleBar|SystemMenuBar|Item 1|Minimize|Maximize|Restore|Close|view_[124])"/u,
  /subrole=AX(?:Close|Minimize|Zoom|FullScreen)Button\b/u,
]
const isFrameControl = (row: string) => frameControls.some(pattern => pattern.test(row))
/** macOS lists the menu bar of the application with each of its windows. */
const container = new Set(['Window', 'Other', 'AXWindow', 'AXGroup', 'AXScrollArea', 'AXSplitGroup', 'AXWebArea',
  'AXMenuBar', 'AXMenuBarItem', 'AXMenu', 'AXMenuItem'])

/**
 * Whether a minimized window still exposes its content. Some applications detach everything except the title bar.
 * @param tree - Unshortened native rows.
 * @returns False when only window frame controls, containers and the application menu remain.
 */
export function exposesContent(tree: string): boolean {
  return tree.split('\n').some((row) => {
    const type = rowType.exec(row)?.[1]
    return type !== undefined && !container.has(type) && !isFrameControl(row)
  })
}

/**
 * Compare what two views show. Focus and selection move when a minimized window receives an action that its
 * application has not displayed yet.
 * @param before - Native rows before the action.
 * @param after - Native rows after the action.
 * @returns Whether anything besides focus and selection differs.
 */
export function contentChanged(before: string, after: string): boolean {
  const content = (tree: string) => tree.split('\n').filter(row => !isFrameControl(row)).join('\n')
    .replace(/ focused\b| selection=(?:\[[^\]]*\]|unavailable)| selectedText="(?:[^"\\]|\\.)*"/gu, '')
  return content(before) !== content(after)
}

/** Records restorations per Agent turn. A window found minimized after its restoration was minimized by the user. */
export class BackgroundWindows {
  private readonly restored = new Map<Agent, Map<string, RestoredWindow & { stops: boolean }>>()
  private readonly settling = new Map<Agent, Promise<void>>()

  /**
   * @param minimize - Return one window to the taskbar unless the user is working in it.
   * @param report - Receives a failed return; the window then stays visible.
   */
  constructor(private readonly minimize: (agent: Agent, window: RestoredWindow) => Promise<void>,
    private readonly report: (error: unknown) => void) {}

  /**
   * Record a restoration that the helper accepted.
   * @param agent - Owner of the turn.
   * @param window - Restored window.
   */
  add(agent: Agent, window: RestoredWindow): void {
    const windows = this.restored.get(agent) ?? new Map<string, RestoredWindow & { stops: boolean }>()
    windows.set(window.windowId, { ...window, stops: true })
    this.restored.set(agent, windows)
  }

  /**
   * Check whether the user took a restored window back.
   * @param agent - Owner of the turn.
   * @param windowId - Window found minimized.
   * @returns Whether work must stop because the user minimized the window after this turn restored it.
   */
  stops(agent: Agent, windowId: string): boolean { return this.restored.get(agent)?.get(windowId)?.stops ?? false }

  /**
   * Continue after the user agreed to work in a window that they minimized again.
   * @param agent - Owner of the turn.
   */
  resume(agent: Agent): void {
    for (const window of this.restored.get(agent)?.values() ?? []) window.stops = false
  }

  /**
   * Wait until the windows of the previous turn are back on the taskbar. The native connection accepts one request at a time.
   * @param agent - Agent about to send a native request.
   */
  async ready(agent: Agent): Promise<void> { await this.settling.get(agent) }

  /**
   * Return every window restored in the ended turn.
   * @param agent - Owner of the ended turn.
   * @param idle - Completion of the operations that the ended turn started.
   * @returns Completion after every attempt; failures reach the reporter.
   */
  settle(agent: Agent, idle: Promise<unknown>): Promise<void> {
    const windows = this.restored.get(agent)
    if (!windows) return this.ready(agent)
    this.restored.delete(agent)
    const work = this.ready(agent).then(async () => {
      await idle
      for (const window of windows.values()) {
        try { await this.minimize(agent, window) } catch (error) { this.report(error) }
      }
    }).finally(() => { if (this.settling.get(agent) === work) this.settling.delete(agent) })
    this.settling.set(agent, work)
    return work
  }
}

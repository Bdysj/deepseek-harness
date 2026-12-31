import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionStatus } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionPendingInteraction } from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { missions, summarize } from '../src/client/mission/model.ts'
import { defaults, readPreferences, Visibility } from '../src/client/mission/visibility.ts'

const sid = (id: string): SessionId => brandString<SessionId>(id)
const spaces: WorkspaceSnapshot = {
  items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready', state: 'idle', error: null,
}

function row(id: SessionId, data: Partial<SessionSummary> = {}): SessionSummary {
  return { id, running: false, blank: false, displayTitle: id, updatedAt: 1, retainedBy: {}, ...data }
}

function catalog(rows: SessionSummary[]): SessionListState {
  return {
    ids: rows.map(item => item.id), byId: Object.fromEntries(rows.map(item => [item.id, item])),
    projectionsBySession: {}, phase: 'ready',
  }
}

function status(patch: Partial<SessionStatus> = {}): SessionStatus {
  return { running: false, completionUnread: false, completionFailed: false, pendingInteraction: undefined, ...patch }
}

function parent(id: SessionId, children: SessionId[], data: Partial<SessionSummary> = {}): SessionSummary {
  return row(id, {
    ...data, projectionValues: {
      subagentCatalog: children.map(child => ({ id: child, mode: 'continuable', label: child, createdAt: 1 })),
    },
  })
}

describe('Mission control', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('waits for sustained concurrency and keeps unread results until the user returns', () => {
    vi.useFakeTimers()
    const emit = vi.fn()
    const view = new Visibility(emit)
    const update = (n: number, unread = false) => { view.update(defaults, n, false, unread, false) }
    update(2)
    vi.advanceTimersByTime(4999)
    update(1)
    vi.advanceTimersByTime(5000)
    expect(emit).not.toHaveBeenCalled()
    update(2)
    vi.advanceTimersByTime(4000)
    update(3)
    vi.advanceTimersByTime(1000)
    expect(emit).toHaveBeenCalledWith(true)
    update(0, true)
    vi.advanceTimersByTime(60000)
    update(0)
    vi.advanceTimersByTime(29999)
    expect(emit).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(emit).toHaveBeenLastCalledWith(false)
    view.dispose()
  })

  it('respects manual mode and cancels pending automatic display on teardown', () => {
    vi.useFakeTimers()
    const emit = vi.fn()
    const view = new Visibility(emit)
    view.update({ ...defaults, mode: 'manual' }, 3, true, false, false)
    view.update({ ...defaults, notify: false }, 1, true, false, false)
    expect(emit).not.toHaveBeenCalled()
    view.update(defaults, 1, true, false, false)
    expect(emit).toHaveBeenCalledWith(true)
    view.update(defaults, 0, false, false, false)
    view.dispose()
    vi.advanceTimersByTime(60000)
    expect(emit).toHaveBeenCalledTimes(1)
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ mode: 'other', threshold: 42 }) })
    expect(readPreferences()).toEqual(defaults)
  })

  it('counts nested requests once and navigates to the exact child of the direct parent', () => {
    const [root, mid, child, other] = [sid('a'), sid('b'), sid('c'), sid('d')] as const
    const list = catalog([
      parent(root, [mid]), parent(mid, [child], { parentId: root, origin: 'subagent' }),
      row(child, { parentId: mid, origin: 'subagent' }), row(other),
    ])
    const interaction = { sessionId: child, key: 'question:1', kind: 'question' } as SessionPendingInteraction
    const signals = new Map([
      [mid, status({ running: true })], [child, status({ pendingInteraction: interaction })],
      [other, status({ running: true })],
    ])
    const summary = summarize(list, signals, spaces)
    expect(summary).toEqual({ ids: [root, other], pending: true, attention: true, unread: false })
    const rows = missions(list, signals, spaces, summary, true)
    expect(rows[0]).toMatchObject({
      agents: 3, group: 'attention', phase: 'question',
      target: { parentSessionId: mid, childSessionId: child, mode: 'continuable' },
    })
    expect(summarize(list, signals, { ...spaces, archivedSessionIds: [root] }).ids).toEqual([other])
  })

  it('does not infer a cold child result from the lead completion', () => {
    const root = sid('parent')
    const list = catalog([parent(root, [sid('missing')]), row(sid('missing'), {
      origin: 'subagent', parentId: root, projectionValues: {
        missionActivity: { phase: 'idle', since: 0, ended: 0 }, subagentTiming: { settledMs: 0 },
      },
    })])
    const signals = new Map([[root, status({ completionUnread: true })]])
    const summary = summarize(list, signals, spaces)
    expect(missions(list, signals, spaces, summary, false)).toEqual([])
    const [recent] = missions(list, signals, spaces, summary, true)
    expect(recent?.root.children[0]?.phase).toBe('unknown')
    expect(recent?.completed).toBe(0)
  })

  it('limits recent results without dropping unread ones or counting workers as chats', () => {
    const history = Array.from({ length: 2000 }, (_, n) => row(sid('h' + String(n)), {
      projectionValues: { missionActivity: { phase: 'done', since: n, ended: n + 1 } },
    }))
    const root = sid('lead')
    const children = Array.from({ length: 100 }, (_, n) => sid('child' + String(n)))
    const list = catalog([...history, parent(root, children),
      ...children.map(id => row(id, { parentId: root, origin: 'subagent' }))])
    const signals = new Map(list.ids.map(id => [id, status({ running: true })] as const))
    for (const item of history) signals.set(item.id, status({ completionUnread: item.id === sid('h0') }))
    const summary = summarize(list, signals, spaces)
    expect(summary.ids).toEqual([root])
    const rows = missions(list, signals, spaces, summary, true)
    expect(rows).toHaveLength(14)
    expect(rows[0]).toMatchObject({ active: 101, agents: 101, group: 'running' })
    expect(rows.at(-1)?.unread).toBe(true)
  })
})

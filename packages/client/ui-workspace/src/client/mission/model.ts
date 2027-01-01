/** Workspace task aggregation over existing immutable session snapshots. */
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionListState, SessionTarget, SessionProjectionMap } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type {} from '@deepseek-ai/dsh-agent-team/client'
import type {} from '@deepseek-ai/dsh-subagent/client'

/** Latest activity or a status derived from live interaction and availability. */
export type Phase = SessionProjectionMap['missionActivity']['phase'] | 'approval' | 'question' | 'external' | 'unknown' | 'syncing'
/** Ordered sections of the task list. */
export type Group = 'attention' | 'running' | 'recent'
/** One agent and its direct children, without messages or tool inputs. */
export interface AgentRow {
  id: SessionId
  target: SessionTarget | undefined
  title: string
  running: boolean
  phase: Phase
  since: number
  ended: number
  route: string
  children: AgentRow[]
}
/** One independently navigable chat with aggregate agent counts. */
export interface Mission {
  root: AgentRow
  group: Group
  target: SessionTarget
  workspace: string
  workspaceId: string
  active: number
  agents: number
  completed: number
  failed: number
  unresolved: number
  unread: boolean
  phase: Phase
  since: number
  ended: number
  progress?: { title: string; done: number; total: number; fraction: number } | undefined
  timeline?: boolean
  tasks: SessionProjectionMap['agentTeam']['tasks']
}

/** Minimal sidebar state before building visible task rows. */
export interface Summary {
  ids: SessionId[]
  pending: boolean
  attention: boolean
  unread: boolean
}

/** Count independently navigable roots. A running descendant keeps an idle lead active.
 * @param list - Session catalog.
 * @param statuses - Live Host state and requests.
 * @param spaces - Workspace archive membership.
 * @returns Active root identities and background signals.
 */
export function summarize(list: SessionListState, statuses: SessionStatusSnapshot, spaces: WorkspaceSnapshot): Summary {
  const active = new Set<SessionId>()
  const archived = new Set(spaces.archivedSessionIds)
  let attention = false
  let unread = false
  let pending = false
  for (const [id, status] of statuses) {
    const row = list.byId[id]
    if (!row || archived.has(id) || !(status.pendingInteraction || (status.running ?? row.running) || status.completionUnread)) continue
    let root = row
    const visited = new Set<SessionId>()
    while (root.origin === 'subagent' && root.parentId && !visited.has(root.id)) {
      visited.add(root.id)
      const parent = list.byId[root.parentId]
      if (!parent) break
      root = parent
    }
    if (root.origin === 'subagent' || root.origin === 'side' || archived.has(root.id) || root.formatStatus === 'migration-required') continue
    if (status.pendingInteraction || (status.running ?? row.running)) active.add(root.id)
    if (status.pendingInteraction) {
      pending = true
      if (!row.retainedBy.mainView) attention = true
    }
    if (root === row && status.completionUnread && !status.running) unread = true
  }
  return { ids: [...active], attention, unread, pending }
}

function facts(list: SessionListState, id: SessionId) {
  return list.projectionsBySession[id]?.values.missionActivity ?? list.byId[id]?.projectionValues?.missionActivity
}

/** Expand only the selected roots and already published catalogs. No history or projection reads over RPC.
 * @param list - Session snapshot.
 * @param statuses - Effective running and interaction flags.
 * @param spaces - Workspaces including archived ids.
 * @param summary - Active root set.
 * @param full - Include recent results and task detail when the board is open.
 * @returns One row per root with stable ordering inside each group.
 */
export function missions(
  list: SessionListState, statuses: SessionStatusSnapshot, spaces: WorkspaceSnapshot, summary: Summary, full: boolean,
): Mission[] {
  const ids = new Set(summary.ids)
  const archived = new Set(spaces.archivedSessionIds)
  if (full) {
    const recent = list.ids.filter((id) => {
      const row = list.byId[id]
      return row && !ids.has(id) && !archived.has(id) && row.origin !== 'side' && row.origin !== 'subagent'
        && row.formatStatus !== 'migration-required' && (facts(list, id)?.ended || statuses.get(id)?.completionUnread)
    })
    const ending = (id: SessionId) => facts(list, id)?.ended || list.byId[id]?.updatedAt || 0
    recent.sort((a, b) => ending(b) - ending(a))
    for (const id of recent.slice(0, 12)) ids.add(id)
    for (const id of recent) if (statuses.get(id)?.completionUnread) ids.add(id)
  }
  const rows: Mission[] = []
  for (const id of ids) {
    const row = list.byId[id]
    if (!row) continue
    const seen = new Set<SessionId>()
    let active = 0
    let completed = 0
    let failed = 0
    let unresolved = 0
    let since = Infinity
    let ended = 0
    let needs: AgentRow | undefined
    const visit = (key: SessionId, target: SessionTarget | undefined, label?: string): AgentRow => {
      seen.add(key)
      const data = list.byId[key]
      const values = list.projectionsBySession[key]?.values
      const activity = facts(list, key)
      const status = statuses.get(key)
      const timing = values?.subagentTiming ?? data?.projectionValues?.subagentTiming
      const identity = values?.subagent ?? data?.projectionValues?.subagent
      const routing = identity?.mode === 'continuable' ? identity.routing : undefined
      const pending = status?.pendingInteraction?.kind
      const running = target !== undefined && (status?.running ?? data?.running ?? false)
      const last = activity?.phase
      const incomplete = key !== id && (!last || last === 'idle') && !timing?.lastTurnEndedAt
        && list.projectionsBySession[key]?.state !== 'ready'
      const phase: Phase = target === undefined ? 'external'
        : pending ? pending === 'approval' ? 'approval' : 'question'
          : running ? !last || last === 'idle' || last === 'done' || last === 'failed' || last === 'stopped' ? 'model' : last
            : last === 'failed' || (status?.completionFailed && !last) ? 'failed'
              : last === 'stopped' ? 'stopped'
                : last === 'done' || timing?.lastTurnCompleted ? 'done'
                  : incomplete ? list.projectionsBySession[key]?.state === 'loading' ? 'syncing' : 'unknown' : 'idle'
      const node: AgentRow = {
        id: key, target, title: label || data?.displayTitle || '', phase, running,
        since: activity?.since || timing?.active?.since || data?.updatedAt || 0,
        ended: activity?.ended || timing?.lastTurnEndedAt || 0,
        route: [routing && (!activity?.model || routing.model === activity.model) ? 'L' + String(routing.level) : undefined,
          activity?.model ?? routing?.model, activity?.effort ?? routing?.reasoningEffort].filter(Boolean).join(' · '),
        children: [],
      }
      if (pending) needs ??= node
      if (running) active++
      if ((running || pending) && node.since) since = Math.min(since, node.since)
      if (phase === 'unknown' || phase === 'syncing') unresolved++
      if (phase === 'done') completed++
      if (phase === 'failed') failed++
      ended = Math.max(ended, node.ended)
      for (const entry of values?.subagentCatalog ?? data?.projectionValues?.subagentCatalog ?? []) {
        if (seen.has(entry.id) || archived.has(entry.id)) continue
        const child = visit(entry.id, entry.mode === 'external' ? undefined
          : { parentSessionId: key, childSessionId: entry.id, mode: entry.mode },
        entry.label || ('name' in entry ? entry.name : undefined))
        node.children.push(child)
      }
      return node
    }
    const root = visit(id, id)
    const space = spaces.items.find(item => item.sessionIds.includes(id))
    const team = list.projectionsBySession[id]?.values.agentTeam ?? row.projectionValues?.agentTeam
    const published = list.projectionsBySession[id]?.values ?? row.projectionValues
    const tree = published?.timelineBrief
    const board = team?.enabled ? team.tasks.filter(item => item.status !== 'deleted') : []
    const todo = published?.missionActivity?.todos
    const completedTasks = board.filter(item => item.status === 'completed').length
    const progress = tree && tree.total && (tree.updated >= (published?.missionActivity?.goalSince ?? root.since) || tree.done < tree.total)
      ? { title: tree.title, done: tree.done, total: tree.total, fraction: tree.progress }
      : board.length ? { title: board.find(item => item.status === 'in_progress')?.subject ?? '',
        total: board.length, done: completedTasks, fraction: completedTasks / board.length }
        : todo?.total ? { ...todo, fraction: todo.done / todo.total } : undefined
    const group = needs ? 'attention' : active ? 'running' : 'recent'
    rows.push({
      root, group, progress, timeline: published?.timelineBrief !== undefined, phase: needs?.phase ?? (!root.running && active ? 'waiting' : root.phase),
      target: needs?.target ?? id, agents: seen.size, active, completed, failed, unresolved,
      workspace: space?.title ?? row.cwd ?? '', workspaceId: space?.workspaceId ?? (row.cwd || '__ungrouped__'),
      unread: !active && !!statuses.get(id)?.completionUnread,
      since: Number.isFinite(since) ? since : root.since, ended: ended || row.updatedAt,
      tasks: full && team?.enabled ? team.tasks.filter(task => task.status !== 'deleted') : [],
    })
  }
  return rows.sort((a, b) => {
    const order = { attention: 0, running: 1, recent: 2 }
    return order[a.group] - order[b.group] || (a.group === 'recent' ? b.ended - a.ended : a.since - b.since)
  })
}

/** Bind the workspace overview to live catalog facts, without retaining any Session. */
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions, SessionTarget } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { en, zh, NS, type Key } from './locales.ts'
import { missions, summarize, type Mission } from './model.ts'
import { Visibility, persist, readPreferences, type Preferences } from './visibility.ts'
import { Board, Badge, Launcher, Preview, PreferencesGroup, type MissionProps } from './views.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'workspace.missions': Key
  }
}

const id = 'mission-control' as MainPanelId

/** Mount the overview for one connected workspace service.
 * @param ctx - Workspace plugin scope.
 * @param sessions - Catalog and summaries shared by the launcher and page.
 * @param spaces - Workspace list.
 * @param open - Existing main-session navigation.
 */
export function mountMissions(ctx: Context, sessions: ISessions, spaces: IWorkspaces, open: (target: SessionTarget) => void): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }), 'mission translations')
  const t = ctx.locale.bind(NS)
  const prefs = createSnapshotStore({ value: readPreferences(), saved: true })
  const badge = createSnapshotStore({ count: 0, attention: false, unread: false, visible: false })
  const board = createSnapshotStore<readonly Mission[]>([])
  const preview = createSnapshotStore<readonly Mission[]>([])
  const connection = ctx.get('connection') as ConnectionHandle
  const state = createSnapshotStore<'loading' | 'ready' | 'reconnect'>('loading')
  const status = ctx.uiSession.sessionStatus
  const panel = ctx.layout.panelInfo
  let visible = false
  let closed = false
  let queued = false
  let lastSignals: ReturnType<typeof status.getSnapshot> | undefined
  let lastArchive: ReturnType<typeof spaces.list.getSnapshot>['archivedSessionIds'] | undefined
  let summary: ReturnType<typeof summarize> = { ids: [], attention: false, unread: false, pending: false }
  let readers = 0
  const memory = { expanded: new Set<SessionId>(), filter: '', scroll: 0 }
  let loading = false
  const unavailable = new Set<SessionId>()
  // Cold child rows contain only a label. Read one visible child's projection at a time.
  function loadDetails(rows: readonly Mission[]): void {
    if (loading || !memory.expanded.size) return
    const list = sessions.list.getSnapshot()
    const missing = (node: Mission['root']): SessionId | undefined => {
      if (!memory.expanded.has(node.id)) return
      for (const child of node.children) {
        const state = list.projectionsBySession[child.id]?.state
        if (child.phase === 'unknown' && !unavailable.has(child.id) && (state === undefined || state === 'idle')
          && list.byId[child.id]?.formatStatus !== 'migration-required') return child.id
        const nested = missing(child)
        if (nested) return nested
      }
      return undefined
    }
    for (const row of rows) {
      if (memory.filter && memory.filter !== row.workspaceId) continue
      const key = missing(row.root)
      if (!key) continue
      loading = true
      void sessions.refreshProjections(key).catch((error: unknown) => {
        // Keep the missing status explicit and allow retry after leaving the board.
        unavailable.add(key)
        ctx.logger.warn('Mission control child projection unavailable', error)
      }).finally(() => {
        loading = false
        schedule()
      })
      break
    }
  }
  const show = new Visibility((value) => {
    visible = value
    schedule()
  })
  function schedule(): void {
    if (queued || closed) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (closed) return
      const list = sessions.list.getSnapshot()
      const workspaces = spaces.list.getSnapshot()
      const online = connection.generation.getSnapshot() !== undefined
      const next = !online ? 'reconnect' : list.phase === 'ready' && workspaces.phase === 'ready' ? 'ready' : 'loading'
      if (state.getSnapshot() !== next) state.set(next)
      const active = panel.getSnapshot().activePanelId === id
      const settings = prefs.getSnapshot().value
      if (next === 'ready') {
        const signals = status.getSnapshot()
        if (signals !== lastSignals || lastArchive !== workspaces.archivedSessionIds || summary.pending
          || summary.ids.some(key => !list.byId[key] || (signals.get(key)?.running === undefined && !list.byId[key]?.running))) {
          summary = summarize(list, signals, workspaces)
          lastSignals = signals
          lastArchive = workspaces.archivedSessionIds
        }
        show.update(settings, summary.ids.length, summary.attention, summary.unread, active)
        if (active) {
          const rows = missions(list, signals, workspaces, summary, true)
          board.set(rows)
          loadDetails(rows)
        } else if (board.getSnapshot().length) {
          unavailable.clear()
          board.set([])
        }
        if (readers && settings.preview && visible && summary.ids.length) {
          preview.set(missions(list, signals, workspaces, summary, false).slice(0, 3))
        } else if (preview.getSnapshot().length) preview.set([])
      } else {
        unavailable.clear()
        show.dispose()
        lastSignals = undefined
      }
      const prev = badge.getSnapshot()
      const attention = settings.notify && summary.attention
      if (prev.count !== summary.ids.length || prev.attention !== attention || prev.visible !== visible || prev.unread !== summary.unread) {
        badge.set({ count: summary.ids.length, attention, visible, unread: summary.unread })
      }
    })
  }
  const change = (patch: Partial<Preferences>): void => {
    const value = { ...prefs.getSnapshot().value, ...patch }
    prefs.set({ value, saved: persist(value) })
  }
  ctx.effect(() => {
    const off = [sessions.list, spaces.list, status, panel, prefs, connection.generation].map(source => source.subscribe(schedule))
    schedule()
    return () => {
      closed = true
      show.dispose()
      for (const dispose of off) dispose()
    }
  }, 'mission status')
  ctx.inject(['sidebarPins'], (scope) => {
    scope.effect(() => {
      const sync = () => { scope.sidebarPins.show(id, badge.getSnapshot().visible) }
      const unbind = scope.sidebarPins.bind(id, (pinned) => { change({ mode: pinned ? 'always' : 'manual' }) })
      sync()
      const off = badge.subscribe(sync)
      return () => { off(); unbind() }
    }, 'mission sidebar visibility')
  })
  const props: MissionProps = {
    hooks: {
      badge, board, prefs, overviewState: state,
      preview: {
        getSnapshot: preview.getSnapshot,
        subscribe: (listener) => {
          ++readers
          schedule()
          const off = preview.subscribe(listener)
          return () => { --readers; off(); schedule() }
        },
      },
    },
    change, open, memory, refresh: schedule,
    timeline: (key) => {
      open(key)
      ctx.get('sidebarRight')?.openTabIn(key, 'timeline')
    },
    select: () => { ctx.layout.selectPanel(id) },
    back: () => { ctx.layout.selectPanel(null) },
    stop: async (key, since) => {
      if (state.getSnapshot() !== 'ready' || !board.getSnapshot().some(item =>
        item.root.id === key && item.root.running && item.root.since === since)) return false
      try {
        return (await ctx.remote.session.cancel({ sessionId: key })).ok
      } catch (_error) {
        // The row shows an unknown outcome and links to the Session for verification.
        return false
      }
    },
  }
  const inject = (): MissionProps => props
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id, locale: NS, inject }, Board))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id, order: 5, label: () => t('title'), locale: NS, inject,
  }, Launcher))
  ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
    name: 'sidebar.panellist.trailing', id, locale: NS, inject,
  }, Badge))
  ctx.slots.inject('conversation.hero.preview', () => ctx.slots.register({
    name: 'conversation.hero.preview', id, locale: NS, inject,
  }, Preview))
  ctx.slots.inject('settings.general.group', () => ctx.slots.register({
    name: 'settings.general.group', id, order: 35, label: () => t('title'), locale: NS, inject,
  }, PreferencesGroup))
}

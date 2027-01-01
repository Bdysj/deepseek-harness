/** Overview, unobtrusive launcher and draft preview share the same task model. */
import { useCallback, useEffect, useState } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionTarget } from '@deepseek-ai/dsh-api-session-controller/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconAgentsOutlineRegular, IconChevronRightOutlineRegular, IconFlatListOutlineRegular, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { AgentRow, Mission, Phase } from './model.ts'
import type { Preferences } from './visibility.ts'
import type { NS } from './locales.ts'
import css from './views.module.css'

export interface MissionProps {
  hooks: {
    board: HostObservable<readonly Mission[]>
    preview: HostObservable<readonly Mission[]>
    prefs: HostObservable<{ value: Preferences; saved: boolean }>
    badge: HostObservable<{ count: number; attention: boolean; unread: boolean; visible: boolean }>
    overviewState: HostObservable<'loading' | 'ready' | 'reconnect'>
  }
  memory: { expanded: Set<SessionId>; filter: string; scroll: number }
  refresh: () => void
  change: (patch: Partial<Preferences>) => void
  timeline?: (id: SessionId) => void
  open: (target: SessionTarget) => void
  select: () => void
  back: () => void
  stop: (id: SessionId, since: number) => Promise<boolean>
}

type View = InjectFace<MissionProps> & PropsLocale<typeof NS>
type Page = View & PropsRuntime<'main'>
type Copy = TranslateNS<typeof NS>

/** @param props - Sidebar geometry and live counts. @returns The panel icon with a rail marker. */
export function Launcher({ size, useBadge }: PropsRuntime<'sidebar.panellist'> & View) {
  const signal = useBadge(value => value.attention ? 'attention' : value.count ? 'running' : value.unread ? 'done' : '')
  return <span className={css.icon}><IconFlatListOutlineRegular size={size} />
    {size > 16 && signal && <i className={css.rail} data-tone={signal} />}</span>
}

/** @param props - Sidebar row state. @returns An active conversation count or an unread indicator. */
export function Badge({ wide, useBadge, t }: PropsRuntime<'sidebar.panellist.trailing'> & View) {
  const { count, attention, unread } = useBadge(value => value)
  if (!wide || (!count && !attention && !unread)) return null
  return <span className={css.badge} data-tone={attention ? 'attention' : count ? 'running' : 'done'}>
    {count > 0 && <span aria-label={t('live')}>{count}</span>}
    {(attention || !count) && <i className={css.dot} aria-label={t(attention ? 'attention' : 'unread')} />}
  </span>
}

function tone(phase: Phase) {
  if (phase === 'question' || phase === 'approval' || phase === 'failed') return 'attention'
  if (phase === 'done') return 'done'
  if (phase === 'idle' || phase === 'stopped' || phase === 'external' || phase === 'unknown' || phase === 'syncing') return 'idle'
  return 'running'
}

function Status({ phase, t }: { phase: Phase; t: Copy }) {
  return <span className={css.status} data-tone={tone(phase)}><i className={css.dot} />{t(phase)}</span>
}

/** @param props - New chat summary binding. @returns At most three rows below the unchanged composer. */
export function Preview({ usePreview, select, open, t, useOverviewState }: PropsRuntime<'conversation.hero.preview'> & View) {
  const rows = usePreview(value => value)
  const online = useOverviewState(value => value === 'ready')
  if (!rows.length || !online) return null
  return <section className={css.preview} data-mission-preview="">
    <div className={css.line}><span>{t('previewTitle')}</span><button onClick={select}>{t('view')}</button></div>
    {rows.map(item => <button className={css.quick} key={item.root.id} onClick={() => { open(item.target) }}>
      <span className={css.ellipsis}>{item.root.title || t('unnamed')}</span>
      {item.agents > 1 && <span className={css.agents}><IconAgentsOutlineRegular size={14} />{item.agents}</span>}
      <Status phase={item.phase} t={t} />
    </button>)}
  </section>
}

function duration(since: number, now: number, t: Copy): string {
  if (!since) return ''
  const minutes = Math.floor((now - since) / 60000)
  return minutes < 1 ? t('now') : String(minutes) + ' ' + t('minutes')
}

interface Detail {
  t: Copy
  timeline?: MissionProps['timeline']
  open: MissionProps['open']
  expanded: Set<SessionId>
  toggle: (id: SessionId) => void
  now: number
}

function Expand({ expanded, toggle, id, t }: Pick<Detail, 'expanded' | 'toggle' | 't'> & { id: SessionId }) {
  const visible = expanded.has(id)
  return <button className={css.expand} aria-expanded={visible} aria-label={t(visible ? 'collapse' : 'expand')}
    onClick={() => { toggle(id) }}><IconChevronRightOutlineRegular size={16} /></button>
}

function Agent({ node, detail, depth }: { node: AgentRow; detail: Detail; depth: number }) {
  const { open, expanded, t, now } = detail
  const target = node.target
  return <>
    <div className={css.agent} style={{ paddingInlineStart: Math.min(4, depth) * 12 }}>
      {depth > 0 && node.children.length > 0 ? <Expand {...detail} id={node.id} /> : <span className={css.spacer} />}
      <button className={css.label} disabled={!target} onClick={() => { if (target) open(target) }}>
        <span>{depth ? node.title || t('unnamed') : t('lead')}</span>
        {node.route && <small>{node.route}</small>}
      </button>
      <Status phase={node.phase} t={t} />
      {node.running && <small>{duration(node.since, now, t)}</small>}
    </div>
    {(depth === 0 || expanded.has(node.id)) && node.children.map(child =>
      <Agent key={child.id} depth={depth + 1} node={child} detail={detail} />)}
  </>
}

function Task({ item, detail, stop, access, online }: {
  item: Mission
  detail: Detail
  stop: MissionProps['stop']
  access: Page['useSessionAccess']
  online: boolean
}) {
  const { t, open, now, expanded } = detail
  const { root, tasks } = item
  const canStop = access(root.id, 'session/cancel')
  const [outcome, setOutcome] = useState<'stopping' | 'stopError'>()
  const count = tasks.filter(task => task.status === 'completed').length
  const recent = item.group === 'recent'
  const review = item.group === 'attention'
  const visible = expanded.has(root.id)
  return <article className={css.card} data-mission-group={item.group}>
    <div className={css.head}>
      <Expand {...detail} id={root.id} />
      <button className={css.label} onClick={() => { open(root.id) }}>
        <span>{root.title || t('unnamed')}</span>
        <small>{item.workspace || t('ungrouped')}</small>
      </button>
      <div className={css.end}>
        <Status phase={item.phase} t={t} />
        <small>{recent ? new Date(item.ended).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
          : duration(item.since, now, t)}</small>
      </div>
    </div>
    <div className={css.details}>
      {item.unread && <span className={css.unread}>{t('unread')}</span>}
      {item.agents > 1 && <span>{t('agents')} {item.agents} · {t('running')} {item.active}
        {item.unresolved === 0 && <> · {t('finished')} {item.completed}</>}</span>}
      {item.failed > 0 && <span>{t('failed')} {item.failed}</span>}
      {item.progress && <span className={css.brief}>
        <progress value={item.progress.fraction} aria-label={t('timeline')} />
        {Math.min(item.progress.fraction < 1 ? 99.9 : 100, Math.round(item.progress.fraction * 1000) / 10)}%
        {' · '}{item.progress.done}/{item.progress.total}
        <small>{item.progress.title}</small>
      </span>}
      {item.timeline && detail.timeline && <button onClick={() => { detail.timeline?.(root.id) }}>{t('timeline')}</button>}
      {review && <button className={css.emphasis} onClick={() => { open(item.target) }}>{t('act')}</button>}
    </div>
    {visible && <div className={css.detailBody}>
      <Agent node={root} detail={detail} depth={0} />
      {tasks.length > 0 && <div className={css.team}>
        <div className={css.line}><span>{t('shared')}</span><span>{count}/{tasks.length}</span></div>
        <progress max={tasks.length} value={count} aria-label={t('shared')} />
        {tasks.map(task => <div key={task.id} className={css.line}>
          <span>{task.subject}{task.ownerName && <small> · {task.ownerName}</small>}</span>
          <small>{t(task.status === 'completed' ? 'done' : task.status === 'in_progress' ? 'running' : task.ready ? 'pending' : 'blocked')}</small>
        </div>)}
      </div>}
      <div className={css.actions}>
        {outcome === 'stopError' && <span role="status">{t('stopError')}</span>}
        {root.running && canStop && <button disabled={!online || outcome === 'stopping'} onClick={() => {
          setOutcome('stopping')
          void stop(root.id, root.since).then((ok) => { setOutcome(ok ? undefined : 'stopError') })
        }}>{t(outcome === 'stopping' ? 'stopping' : 'stop')}</button>}
        <button className={css.emphasis} onClick={() => { open(root.id) }}>{t('open')}</button>
      </div>
    </div>}
  </article>
}

/** @param props - Main panel actions and live rows. @returns The cross-workspace overview. */
export function Board({ timeline, useBoard, useOverviewState, t, open, memory, refresh, back, stop, useSessionAccess }: Page) {
  const rows = useBoard(value => value)
  const state = useOverviewState(value => value)
  const [expanded, setExpanded] = useState(memory.expanded)
  const [filter, setFilter] = useState(memory.filter)
  const [now, setNow] = useState(Date.now)
  const running = rows.some(row => row.group !== 'recent')
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => { setNow(Date.now()) }, 15000)
    return () => { clearInterval(timer) }
  }, [running])
  const restore = useCallback((node: HTMLDivElement | null) => {
    if (node && node.scrollHeight > node.clientHeight) node.scrollTop = memory.scroll
  }, [memory, rows.length > 0])
  const options = new Map(rows.map(row => [row.workspaceId, row.workspace || t('ungrouped')]))
  const selected = options.has(filter) ? filter : ''
  const visible = selected ? rows.filter(row => row.workspaceId === selected) : rows
  const detail = { t, open, timeline, expanded, now, toggle: (key: SessionId) => {
    const next = new Set(expanded)
    if (!next.delete(key)) next.add(key)
    memory.expanded = next
    setExpanded(next)
    refresh()
  } }
  return <div className={css.page} data-mission-control="" ref={restore} onScroll={(event) => { memory.scroll = event.currentTarget.scrollTop }}>
    <div className={css.content}>
      <div className={css.header}>
        <h1>{t('title')}</h1>
        <button onClick={back}>{t('close')}</button>
      </div>
      <div className={css.bar}>
        <span>{t('live')} {visible.filter(row => row.group !== 'recent').length}</span>
        <span>{t('agents')} {visible.reduce((sum, row) => sum + (row.group === 'recent' ? 0 : row.agents), 0)}</span>
        <select aria-label={t('all')} value={selected} onChange={(event) => {
          memory.filter = event.target.value
          setFilter(memory.filter)
          refresh()
        }}>
          <option value="">{t('all')}</option>
          {Array.from(options, ([key, label]) => key && <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {state !== 'ready' && <p role="status">{t(state)}</p>}
      {!visible.length && state === 'ready' && <div className={css.empty}><IconFlatListOutlineRegular size={30} />{t('empty')}</div>}
      {(['attention', 'running', 'recent'] as const).map((group) => {
        const items = visible.filter(item => item.group === group)
        return items.length > 0 && <section key={group}>
          <h2>{t(group)} <span>{items.length}</span></h2>
          {items.map(item => <Task key={item.root.id} detail={detail} item={item} stop={stop}
            online={state === 'ready'} access={useSessionAccess} />)}
        </section>
      })}
    </div>
  </div>
}

/** @param props - Device preferences and update callback. @returns General settings controls. */
export function PreferencesGroup({ usePrefs, change, t }: PropsRuntime<'settings.general.group'> & View) {
  const { value, saved } = usePrefs(s => s)
  const setPreview = useCallback((preview: boolean) => { change({ preview }) }, [change])
  const setNotify = useCallback((notify: boolean) => { change({ notify }) }, [change])
  return <div className={css.settings}>
    <label className={css.line}>{t('mode')}
      <select value={value.mode} onChange={(event) => { change({ mode: event.target.value as Preferences['mode'] }) }}>
        {(['auto', 'always', 'manual'] as const).map(mode => <option key={mode} value={mode}>{t(mode)}</option>)}
      </select>
    </label>
    {value.mode === 'auto' && <label className={css.line}>{t('threshold')}
      <select value={value.threshold} onChange={(event) => { change({ threshold: Number(event.target.value) }) }}>
        {Array.from({ length: 9 }, (_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}
      </select>
    </label>}
    {value.mode !== 'manual' && <div className={css.line}>{t('preview')}
      <Switch label={t('preview')} checked={value.preview} onChange={setPreview} />
    </div>}
    {value.mode === 'auto' && <div className={css.line}>{t('notify')}
      <Switch label={t('notify')} checked={value.notify} onChange={setNotify} />
    </div>}
    <small>{t('fallback')}</small>
    {!saved && <div role="status">{t('unsaved')}</div>}
  </div>
}

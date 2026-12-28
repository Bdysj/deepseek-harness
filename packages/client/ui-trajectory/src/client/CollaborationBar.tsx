/* Session-wide collaboration facts, independent of the paged trajectory ledger. */
import type {} from '@deepseek-ai/dsh-agent-team/client'
import type { ConvViewProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconAgentsOutlineRegular, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import css from './CollaborationBar.module.css'

type Props = Pick<ConvViewProps, 'sessionId' | 'useSessions'> & PropsLocale<'trajectory'>

/**
 * Show current assignments and received messages across the visible agent tree.
 * @param props - the current Session, shared catalog, live statuses and translator.
 * @returns a collapsible header only for conversations with children.
 */
export function CollaborationBar({ sessionId, useSessions, t }: Props) {
  const projections = useSessions(state => state.projectionsBySession)
  const summaries = useSessions(state => state.byId)
  const values = (id: SessionId) => projections[id]?.values ?? summaries[id]?.projectionValues
  const root = values(sessionId)
  if (!root?.subagentCatalog?.length) return null

  const rows: { id: SessionId; name: string; label?: string | undefined }[] = [{ id: sessionId, name: t('team.lead') }]
  const seen = new Set([sessionId])
  for (const parent of rows) {
    for (const child of values(parent.id)?.subagentCatalog ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      rows.push({ id: child.id, name: 'name' in child ? child.name : child.id, label: child.label })
    }
  }
  const tasks = root.agentTeam?.tasks.filter(task => task.status !== 'deleted') ?? []
  const completed = tasks.filter(task => task.status === 'completed').length
  const levels = new Map<number, number>()
  const levelName = (level: number) => t('team.level', { level: String(level) })
  let messages = 0
  let upgrades = 0
  let downgrades = 0
  const members = rows.map(({ id, name, label }) => {
    const snapshot = values(id)
    const activity = snapshot?.agentCollaboration
    messages += activity?.received ?? 0
    upgrades += activity?.upgrades ?? 0
    downgrades += activity?.downgrades ?? 0
    const identity = snapshot?.subagent
    const route = identity?.mode === 'continuable' ? identity.routing : undefined
    const last = snapshot?.modelSelection?.lastUsed
    const model = last ?? route
    const assigned = route && model && route.provider === model.provider && route.model === model.model
      && route.reasoningEffort === model.reasoningEffort ? route : undefined
    const previous = assigned?.previousLevel
    if (assigned) levels.set(assigned.level, (levels.get(assigned.level) ?? 0) + 1)
    const running = summaries[id]?.running
    let state = t('team.idle')
    if (running) state = t('team.running')
    else if (snapshot?.subagentTiming?.lastTurnCompleted) state = t('team.done')
    const owned = tasks.filter(task => task.ownerId === id).map(task => task.subject)
    return (
      <li key={id} className={css.member}>
        <div className={css.line}>
          <strong>{name}</strong>
          {assigned && <span className={css.level}>
            {previous !== undefined && previous !== assigned.level && levelName(previous) + ' → '}{levelName(assigned.level)}
          </span>}
          {model && <span>{model.provider}/{model.model} · {model.reasoningEffort ?? t('team.default')}</span>}
          <span className={css.status}>{state}</span>
        </div>
        {(owned.length > 0 || label) && <div>{owned.length > 0 ? owned.join(' · ') : label}</div>}
        {assigned?.reason && <div className={css.reason}>{t('team.reason')} · {assigned.reason}</div>}
      </li>
    )
  })
  return (
    <details className={css.bar} data-trajectory-collaboration="">
      <summary className={css.summary}>
        <span className={css.heading}><IconChevronRightOutlineRegular size={12} /><IconAgentsOutlineRegular size={16} />
          {t('team.title')} · {rows.length}
        </span>
        {tasks.length > 0 && <span>{t('team.tasks')} {completed}/{tasks.length}</span>}
        <span>{t('team.messages')} {messages}</span>
        {[...levels].sort(([a], [b]) => a - b).map(([level, count]) =>
          <span className={css.level} key={level}>{levelName(level)} × {count}</span>)}
      </summary>
      <div className={css.body}>
        <ul className={css.members}>{members}</ul>
        {(levels.size > 0 || upgrades + downgrades > 0) && (
          <div className={css.changes}>{t('team.up')} {upgrades} · {t('team.down')} {downgrades}</div>
        )}
      </div>
    </details>
  )
}

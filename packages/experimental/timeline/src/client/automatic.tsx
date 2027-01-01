import { useEffect, useState } from 'react'
import type { UseProjection } from '@deepseek-ai/dsh-api-session-controller/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-agent-team/client'
import type {} from '@deepseek-ai/dsh-subagent/client'
import type {} from '@deepseek-ai/dsh-tool-todo/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Config } from '../config.ts'
import { Progress } from './Progress.tsx'

/** Select a single progress source. Do not merge similarly named tasks across boards. */
export function useWork(read: UseProjection) {
  const team = read('agentTeam')
  const activity = read('missionActivity')
  const brief = read('timelineBrief')
  const since = activity?.goalSince ?? activity?.since ?? 0
  const children = read('subagentCatalog')?.filter(item => item.createdAt >= since) ?? []
  const todos = read('todos')
  const shared = team?.enabled ? team.tasks.filter(task => task.status !== 'deleted') : []
  const entries = shared.length ? shared.map(task => ({
    id: task.id, title: task.subject, owner: task.ownerName, ownerId: task.ownerId, waiting: task.ready ? 0 : task.blockedBy.length,
    done: task.status === 'completed', active: task.status === 'in_progress',
  })) : (activity?.todos ? todos ?? [] : []).map((item, index) => ({
    id: String(index), title: item.content, owner: undefined, ownerId: undefined, waiting: 0,
    done: item.status === 'completed', active: item.status === 'in_progress',
  }))
  const done = entries.filter(entry => entry.done).length
  return { team: team?.enabled === true, entries, children, done, since, activity,
    brief: brief && (brief.updated >= since || brief.done < brief.total) ? brief : undefined }
}

type Work = ReturnType<typeof useWork>

/** Automatic opening is edge-triggered by the session owner, independent of user-initiated opening. */
export function display(work: Work, settings: Config | undefined, elapsed: number) {
  const count = work.brief?.total ?? work.entries.length
  if (work.team) return 'panel'
  if (settings?.autoShow === false) return 'hidden'
  if (work.children.length >= 2 || count >= (settings?.expandAt ?? 6)
    || (elapsed >= (settings?.expandSeconds ?? 300) && count > (work.brief?.done ?? work.done))) return 'panel'
  if (count >= (settings?.showAt ?? 3)
    || (elapsed >= (settings?.stripSeconds ?? 90) && (work.activity?.stages ?? 0) >= 2)) return 'strip'
  return 'hidden'
}

/** Wake only at the two thresholds, never on individual tokens. */
export function useVisibility(work: Work, settings: Config | undefined, running: boolean) {
  const [, tick] = useState(0)
  const short = settings?.stripSeconds ?? 90
  const long = settings?.expandSeconds ?? 300
  const since = work.since
  useEffect(() => {
    if (!running || !since || work.team || settings?.autoShow === false) return
    const timers = [short, long].map(seconds => since + seconds * 1000 - Date.now())
      .filter(delay => delay >= 0).map(delay => setTimeout(() => { tick(n => n + 1) }, delay + 1))
    return () => { for (const timer of timers) clearTimeout(timer) }
  }, [running, since, short, long, work.team, settings?.autoShow])
  return display(work, settings, since ? ((work.activity?.ended || Date.now()) - since) / 1000 : 0)
}

/** Current Team board or flat Todo plan, without model-generated placeholder tasks. */
export function WorkList({ work, t, running, openChild }: { work: Work; running: boolean; openChild: (id: SessionId) => void } & PropsLocale<'timeline'>) {
  const { entries, children, done } = work
  return <section className="timeline-live" aria-label={t('tasks')}>
    {entries.length > 0 ? <>
      <strong>{done}/{entries.length} {t('leafTasks')}</strong>
      <Progress value={done / entries.length} status={done === entries.length ? 'done' : 'active'} label={t('progress')} t={t} />
      {entries.map(item => <div key={item.id} className="timeline-live-row">
        <span>{item.title}{item.owner && <small>{item.ownerId && children.some(child => child.id === item.ownerId)
          ? <button type="button" onClick={() => { if (item.ownerId) openChild(item.ownerId) }}>{item.owner}</button>
          : item.owner}</small>}</span>
        <small>{item.done ? t('done') : item.active ? t('active') : item.waiting ? t('depends') + ' · ' + item.waiting : t('pending')}</small>
      </div>)}
    </> : <strong>{t(running ? 'working' : work.team ? 'standby' : 'emptyTasks')}</strong>}
    {children.length > 0 && <details open><summary>{t('workers')} · {children.length}</summary>
      {children.map((child, index) => <div className="timeline-live-row" key={child.id}>
        <button type="button" onClick={() => { openChild(child.id) }}>
          {child.label || ('name' in child && child.name) || t('workers') + ' ' + (index + 1)}
        </button>
      </div>)}
    </details>}
  </section>
}

/** Content-free activity projection for the Session list and reconnect baseline. */
import type {} from './types.ts'
import type {} from '@deepseek-ai/dsh-tool-todo/client'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { z } from 'zod'

const phase = z.enum([
  'idle', 'model', 'read', 'write', 'command', 'desktop', 'tool', 'waiting', 'retry', 'compact', 'done', 'failed', 'stopped',
])
const view = z.object({
  goalSince: z.number().optional(), stages: z.number().optional(), lastWork: phase.optional(),
  todos: z.object({ total: z.number(), done: z.number(), title: z.string() }).optional(),
  phase, since: z.number(), ended: z.number(), model: z.string().optional(), effort: z.string().optional(),
})
type Activity = z.infer<typeof view>
const initial: Activity = { phase: 'idle', since: 0, ended: 0 }

function toolPhase(name: string): Activity['phase'] {
  switch (name) {
    case 'read': case 'read_file': case 'grep': case 'glob': return 'read'
    case 'edit': case 'write': case 'apply_patch': case 'write_file': return 'write'
    case 'bash': case 'pwsh': case 'shell': return 'command'
    case 'deepshit_computer_use': case 'computer_use': return 'desktop'
    case 'wait_agent': case 'wait_agents': case 'wait': return 'waiting'
    default: return 'tool'
  }
}

/** Publish transitions only. The Host running flag remains authoritative after recovery. */
export const missionActivity = {
  key: 'missionActivity',
  stateVersion: 2,
  stateSchema: view,
  init: (): Activity => initial,
  apply: (state, event): Activity => {
    let next: Activity['phase']
    switch (event.type) {
      case 'turn/start':
        return { ...state, since: event.time, ended: 0, phase: 'model' }
      case 'user/message': {
        if (!state.since || event.data.source.kind !== 'user' || state.goalSince === state.since) return state
        const { todos: _todos, stages: _stages, lastWork: _lastWork, ...current } = state
        return { ...current, goalSince: state.since }
      }
      case 'todo/write': {
        const items = event.data.todos
        return { ...state, todos: { total: items.length, done: items.filter(item => item.status === 'completed').length,
          title: (items.find(item => item.status === 'in_progress') ?? items[0])?.content.slice(0, 100) ?? '' } }
      }
      case 'request/header': {
        const { model, reasoningEffort } = event.data.header.config
        if (state.model === model && state.effort === reasoningEffort) return state
        const { effort: _previousEffort, ...timing } = state
        return { ...timing, model, ...(reasoningEffort === undefined ? {} : { effort: reasoningEffort }) }
      }
      case 'step/start':
      case 'request/context':
        next = 'model'
        break
      case 'tool/call':
        next = toolPhase(event.data.name)
        if (['read', 'write', 'command', 'desktop'].includes(next) && state.lastWork !== next)
          return { ...state, phase: next, lastWork: next, stages: (state.stages ?? 0) + 1 }
        break
      case 'turn/end': {
        const kind = event.data.reason.kind
        return { ...state, ended: event.time, phase: kind === 'completed' ? 'done' : kind === 'error' ? 'failed' : 'stopped' }
      }
      default: {
        const type: string = event.type
        if (type === 'compaction/start' && !state.ended) next = 'compact'
        else if (type === 'compaction/end' && !state.ended) next = 'model'
        else if (type === 'llm/retry') next = 'retry'
        else if (type === 'llm/retry-started') next = 'model'
        else return state
      }
    }
    return next === state.phase ? state : { ...state, phase: next }
  },
  wire: { viewSchema: view, view: state => state },
} satisfies ProjectionDefinition<'missionActivity', Activity>

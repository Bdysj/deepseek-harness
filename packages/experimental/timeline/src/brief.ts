import type {} from '@deepseek-ai/dsh-api-session-controller/types'
import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store'
import { importReadySchema, importRecordSchema, removalRecordSchema, selectionRecordSchema, treeRecordSchema } from './records.ts'
import type { Tree } from './records.ts'
import { measureAll } from './tasks.ts'

const brief = z.object({
  id: z.string(), title: z.string(), total: z.number(), done: z.number(), progress: z.number(), updated: z.number(),
})
const schema = z.object({
  trees: z.array(brief), current: brief.nullable(), inherited: z.number(), sessionId: z.string(),
  prepared: z.object({ callId: z.string(), value: brief }).nullable(),
})

function summarize(tree: Tree) {
  const tasks = tree.tasks.filter(item => item.status !== 'retired')
  const parents = new Set(tasks.map(item => item.parent))
  const leaves = tasks.filter(item => !parents.has(item.id))
  return {
    id: tree.id, title: tree.title, total: leaves.length, done: leaves.filter(item => item.status === 'done').length,
    progress: measureAll(tasks, false).get(null)?.progress ?? 0, updated: tree.lastTaskUpdate ?? tree.createdAt,
  }
}

/** Keep only a count and weighted share per tree for background chats. Never send task details in the list. */
export const timelineBrief = {
  key: 'timelineBrief', stateVersion: 1, stateSchema: schema,
  init: (header, inherited) => ({ sessionId: header.id, inherited, current: null, prepared: null, trees: [] }),
  wire: { viewSchema: brief.nullable(), view: state => state.current },
  apply(state, event) {
    if (event.type === 'session/end-seed' && state.prepared) return { ...state, prepared: null }
    const record = pluginRecordOf(event)
    if (!record || !record.type.startsWith('plugin:timeline/')) return state
    const valid = (id: string) => event.seq < state.inherited || id === state.sessionId
    if (record.type === 'plugin:timeline/select' || record.type === 'plugin:timeline/remove') {
      const { data } = (record.type === 'plugin:timeline/select' ? selectionRecordSchema : removalRecordSchema).safeParse(record.data)
      if (!data || !valid(data.sessionId)) return state
      const index = state.trees.findIndex(tree => tree.id === data.treeId)
      if (index < 0) return state
      if (record.type === 'plugin:timeline/select') return { ...state, current: state.trees[index] ?? null }
      const trees = state.trees.filter(tree => tree.id !== data.treeId)
      return { ...state, trees, current: state.current?.id === data.treeId ? trees[index] ?? trees.at(-1) ?? null : state.current }
    }
    let current
    if (record.type === 'plugin:timeline/import-ready') {
      const { data } = importReadySchema.safeParse(record.data)
      if (!data || !valid(data.sessionId) || state.prepared?.callId !== data.callId) return state
      current = state.prepared.value
    } else if (record.type === 'plugin:timeline/import' || record.type === 'plugin:timeline/tree') {
      const { data } = (record.type === 'plugin:timeline/tree' ? treeRecordSchema : importRecordSchema).safeParse(record.data)
      if (!data || !valid(data.sessionId)) return state
      current = summarize(data.tree)
      if ('prepared' in data && data.prepared) return { ...state, prepared: { value: current, callId: data.callId } }
    } else return state
    const trees = [...state.trees]
    const index = trees.findIndex(tree => tree.id === current.id)
    trees[index < 0 ? trees.length : index] = current
    return { ...state, current, trees, prepared: record.type === 'plugin:timeline/import-ready' ? null : state.prepared }
  },
} satisfies ProjectionDefinition<'timelineBrief', z.infer<typeof schema>>

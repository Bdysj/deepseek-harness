/**
 * Host-only Session projection of the route that produced the latest assistant message.
 *
 * @module @deepseek-ai/dsh-compaction-basic/answered-route
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'

const route = z.object({ provider: z.string(), model: z.string(), reasoningEffort: z.string().optional() }).strict()
const stateSchema = z.object({ requested: route.nullable(), answered: route.nullable() }).strict()

/** The last header may belong to a rejected switch. Only an answer promotes its effort. */
export type AnsweredRoute = z.infer<typeof stateSchema>

/**
 * Fold of every `assistant/message` source. A request that ends without an
 * assistant message, such as one the provider rejects, leaves the state unchanged.
 */
export const answeredRouteProjectionDefinition = {
  key: 'compactionAnsweredRoute',
  stateVersion: 2,
  stateSchema,
  init: (): AnsweredRoute => ({ requested: null, answered: null }),
  apply: (state, event) => {
    if (event.type === 'request/header') {
      const { provider, model, reasoningEffort } = event.data.header.config
      const current = state.requested
      if (current?.provider === provider && current.model === model && current.reasoningEffort === reasoningEffort) return state
      return { ...state, requested: { provider, model, ...reasoningEffort === undefined ? {} : { reasoningEffort } } }
    }
    if (event.type !== 'assistant/message') return state
    const { provider, model } = event.data.message.source
    const requested = state.requested
    const answered: NonNullable<AnsweredRoute['answered']> = requested?.provider === provider && requested.model === model ? requested : { provider, model }
    const last = state.answered
    if (last?.provider === provider && last.model === model && last.reasoningEffort === answered.reasoningEffort) return state
    return { ...state, answered }
  },
} satisfies ProjectionDefinition<'compactionAnsweredRoute', AnsweredRoute>

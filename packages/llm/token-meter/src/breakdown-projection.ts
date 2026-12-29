/**
 * Heuristic composition of the current retained surface, independent of route
 * image pricing. Only system and environment reminders retain per-node
 * prices so a compaction can subtract them without replaying messages.
 */

import { z } from 'zod'
import { deriveEventMessage, isSurfaceEvent, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SurfaceEvent } from '@deepseek-ai/dsh-session'
import { canonicalHeader } from '@deepseek-ai/dsh-session-store'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
// Type-only: the `compaction/*` SessionEventMap merges (shadow-price events).
import type {} from '@deepseek-ai/dsh-compaction'
import { estimateMessage, estimateToolsTokens } from './estimate.ts'
import { settlementUsage } from './usage-projection.ts'
// Type-only: the client projection key and value declaration.
import type {} from './projection.ts'

const tokenCount = z.number().int().nonnegative()
const sessionSeq = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).transform(SessionSeq)

const breakdownSchema = z.object({
  systemTokens: tokenCount,
  toolsTokens: tokenCount,
  messageTokens: tokenCount,
  tools: z.object({ native: z.array(z.string()), mcp: z.array(z.string()), mcpTokens: tokenCount }).optional(),
  reminders: z.object({ skills: z.array(z.string()), skillTokens: tokenCount, runtimeTokens: tokenCount }).optional(),
  latestUsage: z.object({
    uncachedInputTokens: tokenCount, cacheReadTokens: tokenCount, cacheWriteTokens: tokenCount, outputTokens: tokenCount,
  }).optional(),
}).strict()

/** One surviving `system/message` node and its heuristic price. */
const systemNodeSchema = z.object({
  seq: sessionSeq,
  tokens: tokenCount,
  kind: z.enum(['skills', 'runtime']).optional(),
  skills: z.array(z.string()).optional(),
}).strict()

/**
 * Shadow price armed by the `compaction/summary` or `compaction/prune` event
 * immediately before a replacement: the replaced range, its heuristic price,
 * and the surviving system prompts inside it.
 */
const claimSchema = z.object({
  start: sessionSeq,
  end: sessionSeq,
  tokens: tokenCount,
  systemSeqs: z.array(sessionSeq),
}).strict()

/** Plain-JSON checkpoint: surviving system prices, the surface total, and an armed claim. */
const contextBreakdownStateSchema = z.object({
  systems: z.array(systemNodeSchema),
  surfaceTokens: tokenCount,
  claim: claimSchema.optional(),
  breakdown: breakdownSchema,
}).strict()
type ContextBreakdownState = z.infer<typeof contextBreakdownStateSchema>
type SystemNode = ContextBreakdownState['systems'][number]
type BreakdownClaim = z.infer<typeof claimSchema>

/** The system prompts and surface total after one surface event. */
interface SurfaceTotals {
  readonly systems: SystemNode[]
  readonly surfaceTokens: number
}

/**
 * Place one surface event's priced node.
 * @param state - state before the event, without its armed claim.
 * @param claim - shadow price armed by the immediately preceding event, if any.
 * @param event - the surface event.
 * @param tokens - the event message's heuristic price.
 * @returns the system prompts and surface total after the event.
 * @throws when a metered replacement names another range than its claim, or
 *   puts a system message in place of a metered range.
 */
function placeSurfaceEvent(
  state: ContextBreakdownState,
  claim: BreakdownClaim | undefined,
  event: SurfaceEvent,
  tokens: number,
): SurfaceTotals {
  const op = event.surfaceOp
  const node: SystemNode = { seq: event.seq, tokens }
  const isSystem = event.type === 'system/message'
  if (event.type === 'user/message') {
    const source = event.data.source
    const kind: string = source.kind
    if (kind === 'skill-catalog' && 'entries' in source && Array.isArray(source.entries)) {
      node.kind = 'skills'
      node.skills = source.entries.flatMap((item: unknown) =>
        typeof item === 'object' && item !== null && 'name' in item && typeof item.name === 'string' ? [item.name] : [])
    } else if (kind === 'runtime-context' || kind === 'time-context') node.kind = 'runtime'
  }
  const track = isSystem || node.kind !== undefined
  if (op === 'append') {
    return { systems: track ? [...state.systems, node] : state.systems, surfaceTokens: state.surfaceTokens + tokens }
  }
  if (claim !== undefined) {
    if (claim.start !== op.startSeq || claim.end !== op.endSeq) {
      throw new Error(
        `context breakdown: replace at seq ${event.seq} over range ${op.startSeq}-${op.endSeq} has no adjacent shadow price`
        + ` (armed claim covers ${claim.start}-${claim.end})`,
      )
    }
    if (isSystem) {
      throw new Error(
        `context breakdown: replace at seq ${event.seq} puts a system message in place of a metered range;`
        + ' its order among the surviving system prompts is unknown',
      )
    }
    const shadowed = new Set<number>(claim.systemSeqs)
    return {
      systems: state.systems.filter(system => !shadowed.has(system.seq)),
      surfaceTokens: state.surfaceTokens + tokens - claim.tokens,
    }
  }
  const index = op.startSeq === op.endSeq ? state.systems.findIndex(system => system.seq === op.startSeq) : -1
  const replaced = state.systems[index]
  if (replaced === undefined) {
    // Bounded state cannot price an unmetered non-system range, so it folds at
    // zero delta; current producers meter every such replacement.
    return { systems: state.systems, surfaceTokens: state.surfaceTokens }
  }
  return {
    systems: track ? state.systems.with(index, node) : state.systems.toSpliced(index, 1),
    surfaceTokens: state.surfaceTokens + tokens - replaced.tokens,
  }
}

/** Publish totals, keeping the previous breakdown object when its figures are unchanged. */
function withTotals(state: ContextBreakdownState, totals: SurfaceTotals): ContextBreakdownState {
  const surfaceTokens = Math.max(0, totals.surfaceTokens)
  let { systemTokens, reminders } = state.breakdown
  if (totals.systems !== state.systems) {
    systemTokens = 0
    let skillTokens = 0
    let runtimeTokens = 0
    const skills = new Set<string>()
    for (const node of totals.systems) {
      if (node.kind === 'skills') {
        skillTokens += node.tokens
        for (const name of node.skills ?? []) skills.add(name)
      } else if (node.kind === 'runtime') runtimeTokens += node.tokens
      else systemTokens += node.tokens
    }
    reminders = skillTokens || runtimeTokens ? { skills: [...skills], skillTokens, runtimeTokens } : undefined
  }
  const messageTokens = Math.max(0, surfaceTokens - systemTokens)
  const breakdown = systemTokens === state.breakdown.systemTokens && messageTokens === state.breakdown.messageTokens
    && reminders === state.breakdown.reminders ? state.breakdown : { ...state.breakdown, systemTokens, messageTokens, reminders }
  return { ...state, systems: totals.systems, surfaceTokens, breakdown }
}

/** Drop an armed claim; the state is returned unchanged when none is armed. */
function withoutClaim(state: ContextBreakdownState): ContextBreakdownState {
  if (state.claim === undefined) return state
  const { claim: _expired, ...unclaimed } = state
  return unclaimed
}

/**
 * Context composition with every surviving system message classified as
 * system tokens; all other visible prices are messages.
 * Appends add their price; a replacement subtracts the shadow price of the
 * adjacent `compaction/summary` or `compaction/prune` event, whose
 * `shadowedSeqs` also name the system prompts it removes, and a system-prompt
 * rewrite subtracts the retained price of the system node it replaces. Tools
 * are priced from the latest request header. No route pricing applies.
 */
export const contextBreakdownProjectionDefinition = {
  key: 'contextBreakdown',
  stateVersion: 8,
  stateSchema: contextBreakdownStateSchema,
  init: (): ContextBreakdownState => ({
    systems: [],
    surfaceTokens: 0,
    breakdown: { systemTokens: 0, toolsTokens: 0, messageTokens: 0 },
  }),
  apply: (state, event) => {
    if (event.type === 'compaction/summary' || event.type === 'compaction/prune') {
      const shadowed = new Set<number>(event.data.shadowedSeqs)
      return {
        ...state,
        claim: {
          start: SessionSeq(event.data.shadowedRange.start),
          end: SessionSeq(event.data.shadowedRange.end),
          tokens: event.data.shadowedTokenCount,
          systemSeqs: state.systems.filter(system => shadowed.has(system.seq)).map(system => system.seq),
        },
      }
    }
    // A claim prices only the event immediately after its metering event.
    let unclaimed = withoutClaim(state)
    if (event.type === 'request/header') {
      const header = canonicalHeader(event.data.header)
      const toolsTokens = estimateToolsTokens(header)
      const all = header.tools ?? []
      const mcp = all.filter(tool => tool.name.startsWith('mcp__'))
      const tools = all.length ? {
        native: all.filter(tool => !tool.name.startsWith('mcp__')).map(tool => tool.name),
        mcp: mcp.map(tool => tool.name),
        mcpTokens: estimateToolsTokens({ ...header, tools: mcp }),
      } : undefined
      if (toolsTokens === unclaimed.breakdown.toolsTokens
        && JSON.stringify(tools) === JSON.stringify(unclaimed.breakdown.tools)) return unclaimed
      return { ...unclaimed, breakdown: { ...unclaimed.breakdown, toolsTokens, tools } }
    }
    if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
      unclaimed = { ...unclaimed, breakdown: { ...unclaimed.breakdown, latestUsage: settlementUsage(event) } }
    }
    if (!isSurfaceEvent(event)) return unclaimed
    const message = deriveEventMessage(event)
    const tokens = message === null ? 0 : estimateMessage(message)
    return withTotals(unclaimed, placeSurfaceEvent(unclaimed, state.claim, event, tokens))
  },
  wire: {
    viewSchema: breakdownSchema,
    view: state => state.breakdown,
    summary: false,
  },
} satisfies ProjectionDefinition<'contextBreakdown', ContextBreakdownState>

/** Ordered, user-owned routes for team delegation. */
import { createHash } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { AgentOptions, ModelSelection } from '@deepseek-ai/dsh-agent'
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { SubagentError } from './error.ts'

/** One complete route from the global settings document. */
export interface ModelTier {
  /** Unique capability rank from 1 to 5. */
  level: number
  /** Provider id in the model catalog. */
  provider: string
  /** Exact model id within this provider. */
  model: string
  /** Fixed reasoning effort id. Omit to use the model default. */
  reasoningEffort?: string | undefined
}

/** Snapshot taken at delegation, ordered by the user's level numbers. */
export interface TierPolicy {
  tiers: readonly ModelTier[]
  upgrade: boolean
  downgrade: boolean
}

/** Selection and its immutable audit fields committed together. */
export type RoutedSelection = SessionEventMap['model/selection']

/**
 * Reject invalid, repeated, or empty levels before exposing the menu to an agent.
 * @param policy - effective global settings for all subagents.
 * @returns a detached snapshot in ascending order.
 */
export function checkedPolicy(policy: TierPolicy): TierPolicy {
  const tiers = policy.tiers.map(tier => ({ ...tier })).sort((a, b) => a.level - b.level)
  if (!tiers.length || tiers.some(({ level, provider, model, reasoningEffort }, index) =>
    !Number.isInteger(level) || level < 1 || level > 5 || tiers[index - 1]?.level === level
    || !provider.trim() || !model.trim() || reasoningEffort?.trim() === '')) {
    throw new SubagentError('Configure distinct levels from 1 to 5 with a provider and model.', 'INVALID_MODEL_SELECTION_SETTINGS')
  }
  return { ...policy, tiers }
}

/**
 * Resolve older programmatic callers without a level. Only an explicitly requested
 * model may influence the default. Inherited parent options cannot raise the level.
 * @param policy - sorted approved levels.
 * @param options - optional model hint from a workflow or internal caller.
 * @returns an approved matching rank or the lowest configured rank.
 */
export function legacyLevel(policy: TierPolicy, options?: AgentOptions): number | undefined {
  if (options?.model !== undefined) {
    const candidates = policy.tiers.filter(t => t.model === options.model
      && (options.provider === undefined || t.provider === options.provider))
    const match = candidates.find(t => t.reasoningEffort === options.reasoningEffort) ?? candidates[0]
    if (match) return match.level
  }
  return policy.tiers[0]?.level
}

/**
 * Bind an allowed level to its whole route, including the absence of explicit effort.
 * @param policy - current global settings.
 * @param requested - level supplied by the caller, optional for a single route or continuation.
 * @param source - origin of this choice.
 * @param previous - last assignment recorded in this child's own history.
 * @param reason - optional task requirement for this choice.
 * @returns the selected model and attribution for the child log.
 */
export function resolveTier(policy: TierPolicy, requested: number | undefined,
  source: NonNullable<RoutedSelection['routing']>['source'], previous?: number, reason?: string): RoutedSelection {
  const retained = previous !== undefined && policy.tiers.some(t => t.level === previous)
  const fallback = policy.tiers.length === 1 || source === 'continuation' ? policy.tiers[0]?.level : undefined
  const level = requested ?? (retained ? previous : fallback)
  const tier = policy.tiers.find(entry => entry.level === level)
  if (!tier) throw new SubagentError('Choose a configured level: ' + policy.tiers.map(t => t.level).join(', '), 'MODEL_ROUTE_NOT_ALLOWED')
  if (source === 'continuation' && retained
    && ((tier.level > previous && !policy.upgrade) || (tier.level < previous && !policy.downgrade))) {
    throw new SubagentError('This level change is disabled. Keep the current level or delegate a new task.', 'MODEL_ROUTE_NOT_ALLOWED')
  }
  const revision = createHash('sha256').update(JSON.stringify(policy)).digest('hex').slice(0, 16)
  return {
    provider: tier.provider, model: tier.model,
    ...tier.reasoningEffort === undefined ? {} : { reasoningEffort: brandString<ReasoningEffortId>(tier.reasoningEffort) },
    routing: {
      level: tier.level, source, revision, ...reason ? { reason } : {},
      ...previous === undefined ? {} : { previousLevel: previous },
    },
  }
}

/**
 * Compare the exact model and effort independently of the recorded tier.
 * @param a - active selection.
 * @param b - configured route.
 * @returns whether both identify the same inference parameters.
 */
export function matchesTier(a: Readonly<ModelSelection> | undefined, b: ModelTier | ModelSelection): boolean {
  return a?.provider === b.provider && a.model === b.model && a.reasoningEffort === b.reasoningEffort
}

/**
 * Preserve the actual assignment on the originating tool result.
 * @param selection - committed model choice.
 * @returns the transition and exact provider, model and effort.
 */
export function tierLabel(selection: RoutedSelection): string {
  const routing = selection.routing
  if (!routing) return ''
  const previous = routing.previousLevel
  const prefix = previous !== undefined && previous !== routing.level ? 'L' + String(previous) + ' → ' : ''
  return [prefix + 'L' + String(routing.level), selection.provider + '/' + selection.model, selection.reasoningEffort].filter(Boolean).join(' · ')
}

/**
 * Keep declarations stable across steps while the offered levels agree.
 * @param policyFor - reads the global routing policy.
 * @param make - builds the ordinary or tier-restricted declaration.
 * @returns the registration with a variant for the active policy.
 */
export function tieredTool(policyFor: () => TierPolicy | undefined,
  make: (levels?: number[], policy?: TierPolicy) => ToolDefinition): ToolDefinition {
  const normal = make()
  const variants = new Map<string, ToolDefinition>()
  return Object.assign(normal, {
    currentDefinition() {
      const policy = policyFor()
      if (!policy) return normal
      const levels = policy.tiers.map(t => t.level)
      const key = [levels.join(','), policy.upgrade, policy.downgrade].join('/')
      let variant = variants.get(key)
      if (!variant) {
        variant = make(levels, policy)
        variants.set(key, variant)
      }
      return variant
    },
  })
}

/**
 * Require one short user-facing task criterion for an explicit model decision.
 * @param input - argument supplied alongside a level.
 * @returns single-line text for the selection log.
 */
export function routingCriterion(input: unknown): string {
  const reason = typeof input === 'string' ? input.trim().replace(/\s+/gu, ' ') : ''
  if (!reason || reason.length > 160) {
    throw new SubagentError('Provide routing_reason with one short task requirement (1–160 characters).', 'INVALID_MODEL_SELECTION_SETTINGS')
  }
  return reason
}

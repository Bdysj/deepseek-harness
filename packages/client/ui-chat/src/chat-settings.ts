/** Chat display preferences stored in the Host user-settings document. */

import z from '@deepseek-ai/schemastery'

/** Settings namespace owned by the Chat target. */
export const CHAT_SETTINGS_NAMESPACE = 'ui-chat'

/** Field carrying the work-details presentation mode. */
export const TRANSCRIPT_VIEW_FIELD = 'transcriptView'

/** Field carrying the independent work-details collapse timing. */
export const COLLAPSE_TIMING_FIELD = 'collapseTiming'

/** Available points when a completed Turn returns to its historical presentation. */
export const COLLAPSE_TIMINGS = ['completion', 'next-input'] as const

/** When a completed Turn returns to its historical presentation. */
export type CollapseTiming = typeof COLLAPSE_TIMINGS[number]

/** Preserve completion-time folding when no timing preference is saved. */
export const DEFAULT_COLLAPSE_TIMING: CollapseTiming = 'completion'

/** Field carrying which Assistant replies stay visible in a folded Turn. */
export const FOLDED_REPLIES_FIELD = 'foldedReplies'

/** Assistant replies kept visible while a completed Turn folds its process: every reply, or only the final answer. */
export const FOLDED_REPLIES = ['all', 'final'] as const

/** Which Assistant replies stay visible while a completed Turn folds its process. */
export type FoldedReplies = typeof FOLDED_REPLIES[number]

/** Keep every Assistant reply visible when no folded-reply preference is saved. */
export const DEFAULT_FOLDED_REPLIES: FoldedReplies = 'all'

/** Work-details presentation modes a user can choose. */
export const TRANSCRIPT_VIEW_MODES = ['compact', 'standard', 'detailed', 'verbose'] as const

/** Work-details presentation mode. */
export type TranscriptViewMode = typeof TRANSCRIPT_VIEW_MODES[number]

/**
 * Saved value from the two-mode generation of this setting. Read as `detailed`;
 * never offered as a choice and never written back.
 */
export const LEGACY_TRANSCRIPT_VIEW_MODE = 'normal'

/** Saved `expanded` values read as `detailed`, without being offered or written back. */
export const LEGACY_EXPANDED_TRANSCRIPT_VIEW_MODE = 'expanded'

/** Every value the durable field accepts: current modes plus legacy saved values. */
const TRANSCRIPT_VIEW_SETTING_VALUES = [
  ...TRANSCRIPT_VIEW_MODES, LEGACY_TRANSCRIPT_VIEW_MODE, LEGACY_EXPANDED_TRANSCRIPT_VIEW_MODE,
] as const

/** Default work details for non-Desktop Web clients. */
export const DEFAULT_TRANSCRIPT_VIEW_MODE: TranscriptViewMode = 'detailed'

/** Performance and usage detail levels accepted by user settings. */
export const PERFORMANCE_USAGE_MODES = ['compact', 'detailed'] as const

/** Performance and usage presentation. */
export type PerformanceUsageMode = typeof PERFORMANCE_USAGE_MODES[number]

/** Preserve detailed accounting for users without an explicit preference. */
export const DEFAULT_PERFORMANCE_USAGE: PerformanceUsageMode = 'detailed'

/** Largest whole-token goal that can be represented exactly. */
export const TOKEN_GOAL_MAX = Number.MAX_SAFE_INTEGER

/** Leave one whole token between each of the five levels. */
export const TOKEN_GOAL_MIN = 4

/** Preserve the original milestones when no token goal has been saved. */
export const DEFAULT_TOKEN_GOAL = 100_000_000

/** Leave six distinct whole-token band edges across the five single-turn intensity zones. */
export const TURN_TOKEN_GOAL_MIN = 6

/** Preserve the default single-turn full-scale maximum when no value has been saved. */
export const DEFAULT_TURN_TOKEN_GOAL = 10_000_000

/** Multiplier converting millions (M) edited in General Settings to whole tokens persisted on disk. */
export const TOKENS_PER_MILLION = 1_000_000

/**
 * Format whole tokens as a plain decimal string in millions (M) without scientific notation.
 * @param tokens - persisted whole-token threshold.
 * @returns normalized decimal text suitable for the numeric settings input.
 */
export function formatTokenGoalMillions(tokens: number): string {
  const scaled = (tokens / TOKENS_PER_MILLION).toFixed(6)
  return scaled.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '')
}

/**
 * Parse a millions (M) input string into whole tokens within the accepted bounds.
 * @param raw - user-entered decimal string in millions (M).
 * @param minTokens - smallest accepted whole-token value.
 * @param maxTokens - largest accepted whole-token value.
 * @returns rounded safe integer token count, or `null` when invalid or out of range.
 */
export function parseTokenGoalMillions(raw: string, minTokens: number, maxTokens: number): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const millions = Number(trimmed)
  if (!Number.isFinite(millions)) return null
  const tokens = Math.round(millions * TOKENS_PER_MILLION)
  if (!Number.isSafeInteger(tokens) || tokens < minTokens || tokens > maxTokens) return null
  return tokens
}

/** Session deletion effects, in settings order: toilet flush, black hole, screen wash. */
export const DELETE_EFFECTS = ['flush', 'blackhole', 'wash'] as const

/** One Session deletion effect. */
export type DeleteEffect = typeof DELETE_EFFECTS[number]

/** Effect played when no choice has been saved. */
export const DEFAULT_DELETE_EFFECT: DeleteEffect = 'flush'

/** Deletion effects play their sound when no choice has been saved. */
export const DEFAULT_DELETE_EFFECT_SOUND = true

/** Destinations for ordinary clicks on Chat HTTP(S) links. */
export type LinkOpening = 'sidebar' | 'new-tab'

/** Preserve the built-in browser for users without an explicit preference. */
export const DEFAULT_LINK_OPENING: LinkOpening = 'sidebar'

/** Durable Chat section shared by the Host schema and browser scope. */
export interface ChatSettings {
  /** Work-details preference; absence uses the client default, and legacy saved values remain accepted. */
  transcriptView?: TranscriptViewMode | typeof LEGACY_TRANSCRIPT_VIEW_MODE | typeof LEGACY_EXPANDED_TRANSCRIPT_VIEW_MODE | null
  /** Independent collapse timing; absence preserves completion-time folding. */
  collapseTiming?: CollapseTiming
  /** Replies kept visible in a folded Turn; absence keeps every reply. */
  foldedReplies?: FoldedReplies
  /** Detail level for composer statistics and completed-Turn usage. */
  performanceUsage: PerformanceUsageMode
  /** Cumulative Session tokens required to reach the final mascot level. */
  tokenGoal?: number
  /** Single-turn tokens required to reach the full 5.0 intensity meter. */
  turnTokenGoal?: number
  /** Default destination for Chat HTTP(S) links. */
  linkOpening: LinkOpening
  /** External metadata is opt-in and never fetched for inline citations. */
  linkCovers?: 'off' | 'click' | 'visible'
  /** Animation played over the window while a Session is deleted. */
  deleteEffect?: DeleteEffect
  /** Whether the deletion effect plays its sound. */
  deleteEffectSound?: boolean
  /** Play the selected animation when deleting a session. */
  deleteEffectEnabled?: boolean
}

/** Durable Chat schema; also the wire envelope the browser scope validates against. */
export const ChatSettingsFields = {
  [COLLAPSE_TIMING_FIELD]: z.union([...COLLAPSE_TIMINGS]).default(DEFAULT_COLLAPSE_TIMING),
  [FOLDED_REPLIES_FIELD]: z.union([...FOLDED_REPLIES]).default(DEFAULT_FOLDED_REPLIES),
  linkCovers: z.union(['off', 'click', 'visible']).default('visible'),
  linkOpening: z.union(['sidebar', 'new-tab']).default(DEFAULT_LINK_OPENING),
  deleteEffect: z.union([...DELETE_EFFECTS]).default(DEFAULT_DELETE_EFFECT),
  deleteEffectEnabled: z.boolean().default(true),
  deleteEffectSound: z.boolean().default(DEFAULT_DELETE_EFFECT_SOUND),
  performanceUsage: z.union([...PERFORMANCE_USAGE_MODES]).default(DEFAULT_PERFORMANCE_USAGE),
  tokenGoal: z.number().step(1).min(TOKEN_GOAL_MIN).max(TOKEN_GOAL_MAX).default(DEFAULT_TOKEN_GOAL),
  turnTokenGoal: z.number().step(1).min(TURN_TOKEN_GOAL_MIN).max(TOKEN_GOAL_MAX).default(DEFAULT_TURN_TOKEN_GOAL),
  // Missing and unrecognized modes defer to the client's default.
  [TRANSCRIPT_VIEW_FIELD]: z.union([...TRANSCRIPT_VIEW_SETTING_VALUES]).loose(),
}

/** Schema for shared configuration values. */
export const ChatSettingsSchema = z.object(ChatSettingsFields)

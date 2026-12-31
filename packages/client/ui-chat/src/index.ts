/** Host registration for browser Chat preferences. */
import type {} from '@deepseek-ai/dsh-settings'

import type { Volatile, Context } from '@deepseek-ai/cordis'
import type { ChatSettings, CollapseTiming, DeleteEffect, FoldedReplies, LinkOpening, PerformanceUsageMode } from './chat-settings.ts'
import z from '@deepseek-ai/schemastery'
import { TRANSCRIPT_VIEW_FIELD } from './chat-settings.ts'

import { ChatSettingsFields } from './chat-settings.ts'

export {
  CHAT_SETTINGS_NAMESPACE, DEFAULT_TRANSCRIPT_VIEW_MODE, LEGACY_TRANSCRIPT_VIEW_MODE,
  LEGACY_EXPANDED_TRANSCRIPT_VIEW_MODE, TRANSCRIPT_VIEW_FIELD,
  TRANSCRIPT_VIEW_MODES, type ChatSettings, type TranscriptViewMode,
} from './chat-settings.ts'

/** Runtime preferences projected to the browser. */
export interface Config {
  /** Completed turn transcript presentation. */
  transcriptView: Volatile<ChatSettings['transcriptView']>
  /** When completed work details return to their historical presentation. */
  collapseTiming: Volatile<CollapseTiming>
  /** Assistant replies kept visible while a completed Turn folds its process. */
  foldedReplies: Volatile<FoldedReplies>
  /** Performance and usage detail level. */
  performanceUsage: Volatile<PerformanceUsageMode>
  /** Cumulative Session tokens required to reach the final mascot level. */
  tokenGoal: Volatile<number>
  /** Single-turn tokens required to reach the full 5.0 intensity meter. */
  turnTokenGoal: Volatile<number>
  /** Default destination for Chat HTTP(S) links. */
  linkOpening: Volatile<LinkOpening>
  /** Remote metadata policy for standalone links. */
  linkCovers: Volatile<NonNullable<ChatSettings['linkCovers']>>
  /** Animation played over the window while a Session is deleted. */
  deleteEffect: Volatile<DeleteEffect>
  /** Whether the deletion effect plays its sound. */
  deleteEffectSound: Volatile<boolean>
  /** Play deletion animations. */
  deleteEffectEnabled: Volatile<boolean>
}

/** Live preferences projected to the browser. */
export const Config = z.object({
  [TRANSCRIPT_VIEW_FIELD]: ChatSettingsFields[TRANSCRIPT_VIEW_FIELD].volatile(),
  collapseTiming: ChatSettingsFields.collapseTiming.volatile(),
  foldedReplies: ChatSettingsFields.foldedReplies.volatile(),
  performanceUsage: ChatSettingsFields['performanceUsage'].volatile(),
  tokenGoal: ChatSettingsFields.tokenGoal.volatile(),
  turnTokenGoal: ChatSettingsFields.turnTokenGoal.volatile(),
  linkCovers: ChatSettingsFields.linkCovers.volatile(),
  linkOpening: ChatSettingsFields.linkOpening.volatile(),
  deleteEffect: ChatSettingsFields.deleteEffect.volatile(),
  deleteEffectEnabled: ChatSettingsFields.deleteEffectEnabled.volatile(),
  deleteEffectSound: ChatSettingsFields.deleteEffectSound.volatile(),
})

/** Host preferences are consumed through the configuration form projection.
 * @param ctx Plugin context used for optional settings presentation.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
}

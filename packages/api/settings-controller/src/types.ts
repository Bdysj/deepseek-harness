/**
 * Browser-safe failure vocabulary and model catalog values of the configuration
 * surfaces this package serves. The redacted views live with their seam in
 * `@deepseek-ai/dsh-settings/types`, whose Cordis event declarations already
 * register that file for the Client compilation face.
 *
 * @module @deepseek-ai/dsh-api-settings-controller/types
 */

import type { LlmModelBadge } from '@deepseek-ai/dsh-llm/types'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /**
     * Every seam refusal that is not a stale write: an unregistered or malformed
     * namespace, a read-only provider, schema validation, storage.
     */
    'settings/rejected': { readonly ns: string }
    /**
     * The stored revision moved after the caller read it. Its own outcome rather
     * than an invalid request: the caller must re-read and re-apply.
     */
    'settings/conflict': { readonly ns: string; readonly expected: number; readonly actual: number }
    /**
     * The provider refused a valid credential write, for example because the
     * stored document no longer parses. The details name only the reference,
     * never the value.
     */
    'credential/rejected': { readonly ref: string }
    /** Default-model initialization cannot inspect configured provider API keys. */
    'models/provider-credentials-unavailable': Record<string, never>
    /** The account provider lists no model to save as the default. */
    'models/provider-models-unavailable': { readonly provider: string }
  }
}

/** Confirmation that the settings document was handed to the native editor. */
export interface SettingsDocumentOpenValue {
  readonly opened: true
}

/** One adapter-owned reasoning effort for an exact model route. */
export interface ModelReasoningEffort {
  readonly id: string
  readonly name: string
  readonly description?: string
}

/** Selectable reasoning metadata for one exact model route. */
export interface ModelReasoning {
  readonly efforts: readonly ModelReasoningEffort[]
  readonly defaultEffort?: string
}

/** One model displayed inside its provider group. */
export interface ModelCatalogModel {
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly reasoning?: ModelReasoning
  /** Provider-authored label shown beside the name; display data only. */
  readonly badge?: LlmModelBadge
}

/** One provider and its successfully loaded model catalog. */
export interface ModelProviderGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly ModelCatalogModel[]
}

/** One provider whose model catalog lookup failed. */
export interface ModelCatalogFailure {
  readonly id: string
  readonly name: string
  readonly message: string
}

/** Exact model route saved as the deployment default. */
export interface ModelCatalogSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Host-generation model catalog and the default used by unconfigured Sessions. */
export interface ModelCatalog {
  readonly default: ModelCatalogSelection
  /** Provider routes with at least one currently available catalog model. */
  readonly routableProviders: readonly string[]
  readonly groups: readonly ModelProviderGroup[]
  readonly failures: readonly ModelCatalogFailure[]
}

/** Follow the current session route or pin one provider and model for all predictions. */
export interface PredictionConfig {
  inputLimit?: number | undefined
  outputLimit?: number | undefined
  enabled: boolean
  /** Auto, current, or a provider effort id. Omitted for pinned routes. */
  followEffort?: string | undefined
  route?: { provider: string; model: string; reasoningEffort?: string | undefined } | undefined
  learning: boolean
  days: number
}

/** Per-profile counts and the last attempt. No raw excerpts or session identifiers. */
export interface PredictionSnapshot {
  config: PredictionConfig
  counts: Record<string, number>
  last?: {
    source: 'review' | 'reply'
    status: 'generated' | 'skipped' | 'timeout' | 'cancelled' | 'error' | 'filtered' | 'cooldown' | 'noSuggestion' | 'private' | 'recent'
      | 'budget' | 'completeAtLimit' | 'emptyResponse' | 'unsupportedEffort'
    route: NonNullable<PredictionConfig['route']>
    following?: boolean | undefined
    inputLimit?: number | undefined
    turns?: number | undefined
    maxTokens: number
    duration: number
    input: number
    output: number
  }
}

/** One atomic preference edit. */
export type PredictionEdit =
  | { action: 'save'; config: PredictionConfig }
  | { action: 'clear' }

/** One transient suggestion, identified for feedback across overlapping turns. */
export interface PredictionHint {
  id: string
  text: string
}

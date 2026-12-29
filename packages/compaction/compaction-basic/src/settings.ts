/**
 * Live preferences shared by the Web and Desktop agent presets.
 * @module @deepseek-ai/dsh-compaction-basic/settings
 */
import { Context, Service, type Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Shared automatic compaction preferences for the active profile. */
    compactionSettings: CompactionSettings
  }
}

/** Host settings sampled before each automatic compaction decision. */
export interface Config {
  /** Controls proactive checks and provider overflow recovery. */
  enabled: Volatile<boolean>
  /** Percentage of the model window before applying the reserve limit. */
  thresholdPercent: Volatile<number>
}

/** Shared across preset-local compaction engines and independent of manual requests. */
export class CompactionSettings extends Service {
  static Config = z.object({
    enabled: z.boolean().default(true).volatile(),
    thresholdPercent: z.number().min(20).max(100).step(1).default(80).volatile(),
  })

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'compactionSettings')
  }

  /** Whether automatic triggers may start new work. */
  get enabled(): boolean {
    return this.config.enabled.get()
  }

  /** Default pressure threshold as a fraction of the routed context window. */
  get thresholdRatio(): number {
    return this.config.thresholdPercent.get() / 100
  }
}

export const name = 'compaction-settings'
export default CompactionSettings

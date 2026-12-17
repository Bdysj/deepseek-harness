/** Version checks for installers published by the DeepShit fork. */
import { gt, valid } from 'semver'
import type { DesktopUpdateState } from './ipc.ts'

const RELEASES = 'https://github.com/Bdysj/deepseek-harness/releases'
const ASSETS = {
  'win-x64': 'Deepshit-Harness-win-x64.exe',
  'mac-arm64': 'Deepshit-Harness-mac-arm64.dmg',
} as const

/**
 * Select the release asset for the current platform.
 * @param platform - the packaged Desktop platform.
 * @returns the version asset and installer download resolver for that platform.
 */
export function forkReleaseAsset(platform: keyof typeof ASSETS) {
  return {
    versionUrl: `${RELEASES}/latest/download/desktop-${platform}.version`,
    installerUrl: (version: string) => `${RELEASES}/download/desktop-v${encodeURIComponent(version)}/${ASSETS[platform]}`,
  }
}

/** Read the latest fork version and publish it through the existing Desktop update indicator. */
export class GithubReleaseCheck {
  private pending: Promise<DesktopUpdateState> | undefined
  private readonly lifetime = new AbortController()
  state: DesktopUpdateState = { phase: 'idle' }

  /**
   * @param installed - installed Desktop version.
   * @param versionUrl - GitHub version asset for this platform.
   * @param publish - updates the native and Web presentation.
   * @param request - HTTP client used to resolve the version asset.
   */
  constructor(
    private readonly installed: string,
    private readonly versionUrl: string,
    private readonly publish: (state: DesktopUpdateState) => void,
    private readonly request: typeof fetch = fetch,
  ) {}

  /**
   * Join concurrent checks. Failed background requests preserve the last published state.
   * @param manual - whether a failed check should be shown.
   * @returns an available version, an up-to-date result, or a check failure.
   */
  async check(manual = false): Promise<DesktopUpdateState> {
    this.pending ??= this.read().finally(() => { this.pending = undefined })
    const result = await this.pending
    if (!this.lifetime.signal.aborted && (manual || result.phase !== 'error')) {
      this.state = result
      this.publish(result)
    }
    return result
  }

  /** Abort requests when the Desktop shell quits. */
  dispose(): void { this.lifetime.abort() }

  private async read(): Promise<DesktopUpdateState> {
    try {
      const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15_000)])
      const response = await this.request(this.versionUrl, { signal })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`GitHub release version returned HTTP ${response.status}`)
      }
      const version = (await response.text()).trim()
      if (version !== valid(version)) throw new Error('GitHub release has an invalid Desktop version')
      return gt(version, this.installed) ? { phase: 'available', version } : { phase: 'idle' }
    } catch (error) {
      return { phase: 'error', failedOperation: 'check', message: error instanceof Error ? error.message : String(error) }
    }
  }
}

/** Version checks, background download, verification, and platform handoff for fork GitHub Releases. */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, constants as fsConstants } from 'node:fs'
import { access, chmod, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { gt, valid } from 'semver'
import type { DesktopGithubUpdateInfo } from '@deepseek-ai/dsh-client-ui-settings-general/types'
import type { DesktopUpdateState } from './ipc.ts'
import { DesktopUpdatePreparationError, downloadFailureDetails } from './update-error.ts'

const execFileAsync = promisify(execFile)

const REPOSITORY = 'Bdysj/deepseek-harness'
const RELEASES = `https://github.com/${REPOSITORY}/releases`
const ASSETS = {
  'win-x64': 'Deepshit-Harness-win-x64.exe',
  'mac-arm64': 'Deepshit-Harness-mac-arm64.dmg',
} as const
const DEFAULT_IDLE_TIMEOUT_MS = 60_000
const PE_MAGIC_M = 0x4d
const PE_MAGIC_Z = 0x5a

/** Supported fork Desktop release platforms. */
export type ForkReleasePlatform = keyof typeof ASSETS

/** Release URLs and artifact metadata for one packaged platform. */
export interface ForkReleaseAsset {
  readonly platform: ForkReleasePlatform
  readonly assetName: string
  readonly versionUrl: string
  readonly installerUrl: (version: string) => string
  readonly sha256Url: (version: string) => string
}

/** How a downloaded fork update will be applied after user confirmation. */
export type ForkInstallMode = 'auto-replace' | 'open-installer'

/** Verified local installer payload awaiting installation handoff. */
export interface PreparedForkUpdate {
  readonly version: string
  readonly installerPath: string
  readonly mode: ForkInstallMode
  readonly stagedAppPath?: string
  readonly targetAppPath?: string
}

/** Platform and shell hooks used by {@link GithubReleaseCheck} for download and install. */
export interface ForkReleaseUpdateOptions {
  readonly asset: ForkReleaseAsset
  readonly cacheDir: string
  readonly execPath?: string
  readonly beforeRestart: (version: string) => Promise<boolean>
  readonly quitApp: () => void
  readonly openInstaller: (installerPath: string) => Promise<string>
  readonly onInstallHandoffFailed?: () => void
  readonly spawnInstaller?: (command: string, args: readonly string[]) => Promise<void>
  readonly canAutoReplaceMac?: (execPath: string) => Promise<string | null>
  readonly stageMacDmg?: (dmgPath: string, stageDir: string) => Promise<string>
  readonly idleTimeoutMs?: number
}

/**
 * Select the release asset for the current platform.
 * @param platform - the packaged Desktop platform.
 * @returns the version asset, installer download resolver, and SHA-256 checksum resolver.
 */
export function forkReleaseAsset(platform: ForkReleasePlatform): ForkReleaseAsset {
  return {
    platform,
    assetName: ASSETS[platform],
    versionUrl: `${RELEASES}/latest/download/desktop-${platform}.version`,
    installerUrl: (version: string) => `${RELEASES}/download/desktop-v${encodeURIComponent(version)}/${ASSETS[platform]}`,
    sha256Url: (version: string) => `${RELEASES}/download/desktop-v${encodeURIComponent(version)}/desktop-${platform}.sha256`,
  }
}

/**
 * Parse a `sha256sum` / `shasum -a 256` line for the expected asset.
 * @param content - raw checksum file contents.
 * @param expectedAssetName - release asset filename that must match when present.
 * @returns normalized 64-character lowercase hex digest, or `null` when malformed or mismatched.
 */
export function parseSha256Checksum(content: string, expectedAssetName: string): string | null {
  const line = content.split(/\r?\n/u).map(entry => entry.trim()).find(entry => entry !== '')
  if (line === undefined) return null
  const match = /^([a-f0-9]{64})(?:\s+\*?(.+))?$/iu.exec(line)
  if (match === null) return null
  const digest = match[1]?.toLowerCase()
  const file = match[2]?.trim()
  if (digest === undefined) return null
  if (file !== undefined && basename(file) !== expectedAssetName) return null
  return digest
}

/**
 * Resolve the enclosing macOS `.app` bundle path when running from a replaceable location.
 * @param execPath - Electron executable path (`process.execPath`).
 * @returns enclosing `.app` path, or `null` when running from a disk image, translocated path, or non-bundle layout.
 */
export function resolveMacAppBundlePath(execPath: string): string | null {
  const normalized = execPath.replaceAll('\\', '/')
  if (normalized.startsWith('/Volumes/') || normalized.includes('/AppTranslocation/')) return null
  const marker = '.app/Contents/MacOS/'
  const index = normalized.indexOf(marker)
  if (index <= 0) return null
  return normalized.slice(0, index + 4)
}

/**
 * Check whether the running macOS `.app` bundle and its parent directory allow in-place replacement.
 * @param execPath - Electron executable path (`process.execPath`).
 * @returns writable `.app` bundle path, or `null` when manual DMG installation is required.
 */
export async function canAutoReplaceMacApp(execPath: string): Promise<string | null> {
  const bundlePath = resolveMacAppBundlePath(execPath)
  if (bundlePath === null) return null
  try {
    await access(bundlePath, fsConstants.W_OK)
    await access(dirname(bundlePath), fsConstants.W_OK)
    return bundlePath
  } catch (_unwritable) {
    return null
  }
}

/**
 * Extract the mounted volume path from `hdiutil attach -plist` XML output.
 * @param plistXml - XML stdout returned by `hdiutil attach -nobrowse -readonly -plist`.
 * @returns mount-point directory path, or `null` when absent.
 */
export function extractHdiutilMountPoint(plistXml: string): string | null {
  const match = /<key>mount-point<\/key>\s*<string>([^<]+)<\/string>/u.exec(plistXml)
  const raw = match?.[1]
  if (raw === undefined || raw.trim() === '') return null
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', '\'')
}

/**
 * Mount a downloaded macOS `.dmg` read-only and copy its `.app` bundle into a local staging folder.
 * @param dmgPath - verified local `.dmg` path.
 * @param stageDir - staging directory owned by the updater cache.
 * @returns path to the staged `.app` bundle ready for atomic swap on quit.
 */
export async function stageMacAppFromDmg(dmgPath: string, stageDir: string): Promise<string> {
  const { stdout } = await execFileAsync('hdiutil', ['attach', '-nobrowse', '-readonly', '-plist', dmgPath], {
    maxBuffer: 2 * 1024 * 1024,
  })
  const mountPoint = extractHdiutilMountPoint(stdout)
  if (mountPoint === null) throw new Error('desktop update: could not determine DMG mount point')
  try {
    const entries = await readdir(mountPoint)
    const appName = entries.includes('DeepShit Harness.app')
      ? 'DeepShit Harness.app'
      : entries.find(entry => entry.endsWith('.app'))
    if (appName === undefined) throw new Error('desktop update: downloaded DMG contains no application bundle')
    await rm(stageDir, { recursive: true, force: true })
    await mkdir(stageDir, { recursive: true })
    const stagedAppPath = join(stageDir, appName)
    await execFileAsync('ditto', [join(mountPoint, appName), stagedAppPath])
    return stagedAppPath
  } finally {
    await execFileAsync('hdiutil', ['detach', mountPoint, '-force']).catch((_detachError: unknown) => {
      // Best-effort volume detach after staging so the error path never masks staging failures.
    })
  }
}

/**
 * Delete cached installers that the running Desktop already superseded. A folder is kept only when it holds a version
 * newer than the installed one, which is a downloaded update the user has not installed yet.
 * Deletion is best-effort: a locked file, such as a Windows installer that is still exiting, is retried at the next launch.
 * @param cacheDir - directory holding one folder per downloaded version.
 * @param installedVersion - version of the running Desktop.
 * @returns the folder names that were removed.
 */
export async function pruneInstalledForkUpdates(cacheDir: string, installedVersion: string): Promise<string[]> {
  let entries: string[]
  try {
    entries = await readdir(cacheDir)
  } catch (_noCache) {
    // No update was ever downloaded on this computer.
    return []
  }
  const installed = valid(installedVersion)
  const stale = entries.filter(entry => installed === null || valid(entry) === null || !gt(entry, installed))
  const removed = await Promise.all(stale.map(entry => rm(join(cacheDir, entry), { recursive: true, force: true })
    .then(() => entry, (_lockedEntry: unknown) => undefined)))
  return removed.filter(entry => entry !== undefined)
}

/**
 * Build the self-deleting POSIX shell script that waits for app exit, atomically swaps the `.app`, and relaunches.
 * All paths are received as positional arguments rather than interpolated into shell source.
 * @returns POSIX `/bin/sh` script text using LF line endings.
 */
export function buildMacAutoReplaceScript(): string {
  return [
    '#!/bin/sh',
    'set -eu',
    'OLD_PID="$1"',
    'STAGED_APP="$2"',
    'TARGET_APP="$3"',
    'BACKUP_APP="$4"',
    'DMG_PATH="$5"',
    'SCRIPT_PATH="$0"',
    'cleanup() { rm -f "$SCRIPT_PATH"; }',
    'trap cleanup EXIT',
    'i=0',
    'while kill -0 "$OLD_PID" 2>/dev/null; do',
    '  i=$((i + 1))',
    '  if [ "$i" -ge 80 ]; then',
    '    open "$DMG_PATH" || true',
    '    exit 1',
    '  fi',
    '  sleep 0.25',
    'done',
    'rm -rf "$BACKUP_APP"',
    'if ! mv "$TARGET_APP" "$BACKUP_APP"; then',
    '  open "$DMG_PATH" || true',
    '  exit 1',
    'fi',
    'if mv "$STAGED_APP" "$TARGET_APP" 2>/dev/null || ditto "$STAGED_APP" "$TARGET_APP"; then',
    '  rm -rf "$BACKUP_APP" "$STAGED_APP"',
    '  open -n "$TARGET_APP" --args --updated || open "$TARGET_APP" || true',
    '  exit 0',
    'fi',
    'rm -rf "$TARGET_APP"',
    'mv "$BACKUP_APP" "$TARGET_APP" || true',
    'open "$DMG_PATH" || true',
    'exit 1',
    '',
  ].join('\n')
}

async function spawnDetachedInstaller(command: string, args: readonly string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, [...args], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function verifyWindowsPeHeader(filePath: string): Promise<void> {
  const handle = await open(filePath, 'r')
  try {
    const header = Buffer.alloc(2)
    const { bytesRead } = await handle.read(header, 0, 2, 0)
    if (bytesRead < 2 || header[0] !== PE_MAGIC_M || header[1] !== PE_MAGIC_Z) {
      throw new Error('desktop update: downloaded Windows installer is invalid')
    }
  } finally {
    await handle.close()
  }
}

async function writeChunk(stream: ReturnType<typeof createWriteStream>, chunk: Uint8Array): Promise<void> {
  if (stream.write(chunk)) return
  await new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      stream.off('drain', onDrain)
      stream.off('error', onError)
    }
    const onDrain = (): void => { cleanup(); resolve() }
    const onError = (error: Error): void => { cleanup(); reject(error) }
    stream.once('drain', onDrain)
    stream.once('error', onError)
  })
}

async function closeStream(stream: ReturnType<typeof createWriteStream>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      stream.off('close', onClose)
      stream.off('error', onError)
    }
    const onClose = (): void => { cleanup(); resolve() }
    const onError = (error: Error): void => { cleanup(); reject(error) }
    stream.once('close', onClose)
    stream.once('error', onError)
    stream.end()
  })
}

async function fileExists(path: string): Promise<boolean> {
  try {
    const info = await stat(path)
    return info.isFile() && info.size > 0
  } catch (_missing) {
    return false
  }
}

/** Check, download, verify, and install updates published by the DeepShit fork on GitHub Releases. */
export class GithubReleaseCheck {
  private pending: Promise<DesktopUpdateState> | undefined
  private downloadOperation: Promise<DesktopUpdateState> | undefined
  private installOperation: Promise<DesktopUpdateState> | undefined
  private prepared: PreparedForkUpdate | undefined
  private checkedAt: number | undefined
  private readonly lifetime = new AbortController()
  state: DesktopUpdateState = { phase: 'idle' }

  /**
   * @param installed - installed Desktop version.
   * @param versionUrl - GitHub version asset for this platform.
   * @param publish - updates the native and Web presentation.
   * @param request - HTTP client used to resolve release metadata and installers.
   * @param options - optional download, verification, and installation handoff bindings.
   */
  constructor(
    private readonly installed: string,
    private readonly versionUrl: string,
    private readonly publish: (state: DesktopUpdateState) => void,
    private readonly request: typeof fetch = fetch,
    private readonly options?: ForkReleaseUpdateOptions,
  ) {}

  /** Installed version and time of the last result published to the UI. */
  get info(): DesktopGithubUpdateInfo {
    return {
      repository: REPOSITORY,
      installedVersion: this.installed,
      ...(this.checkedAt === undefined ? {} : { checkedAt: this.checkedAt }),
    }
  }

  /** Prepared install strategy once a download is verified, or `undefined` before download completes. */
  get installMode(): ForkInstallMode | undefined {
    return this.prepared?.mode
  }

  /**
   * Join concurrent checks. Failed background requests preserve the last published state.
   * Active downloads, verifications, installations, and ready payloads are never clobbered.
   * @param manual - whether a failed check should be shown.
   * @returns an available version, an up-to-date result, active state, or a check failure.
   */
  async check(manual = false): Promise<DesktopUpdateState> {
    if (this.downloadOperation !== undefined || this.installOperation !== undefined
      || this.prepared !== undefined || this.state.phase === 'installing') {
      return this.state
    }
    this.pending ??= this.read().finally(() => { this.pending = undefined })
    const result = await this.pending
    if (!this.lifetime.signal.aborted && (manual || result.phase !== 'error')) {
      this.state = result
      this.checkedAt = Date.now()
      this.publish(result)
    }
    return result
  }

  /**
   * Download and verify the platform installer for the confirmed version.
   * @param version - exact version displayed in the user's download confirmation.
   * @returns ready state once verified, or a classified download failure.
   */
  async download(version: string): Promise<DesktopUpdateState> {
    const options = this.options
    if (options === undefined) {
      throw new Error('desktop update: fork release download is not configured')
    }
    if (this.installOperation !== undefined || this.state.phase === 'installing') return this.state
    if (this.prepared?.version === version && await fileExists(this.prepared.installerPath)) {
      return this.setState({ phase: 'ready', version })
    }
    this.downloadOperation ??= this.performDownload(version, options).finally(() => {
      this.downloadOperation = undefined
    })
    return this.downloadOperation
  }

  /**
   * Install a verified fork update via silent auto-replace or manual DMG fallback.
   * @param version - exact version displayed in the confirmation dialog.
   * @returns handoff state, restored ready state on cancellation, or a classified installation error.
   */
  async install(version: string): Promise<DesktopUpdateState> {
    const options = this.options
    if (options === undefined) {
      throw new Error('desktop update: fork release install is not configured')
    }
    const prepared = this.prepared
    if (prepared === undefined || prepared.version !== version || this.downloadOperation !== undefined) {
      throw new Error('desktop update: confirmed fork update is not ready')
    }
    this.installOperation ??= this.performInstall(prepared, options).finally(() => {
      this.installOperation = undefined
    })
    return this.installOperation
  }

  /** Abort active network requests when the Desktop shell quits. */
  /**
   * Remove installers of versions up to the installed one once the updated Desktop is running.
   * @returns the removed version folders; empty without a download cache.
   */
  async pruneInstalled(): Promise<string[]> {
    return this.options === undefined ? [] : await pruneInstalledForkUpdates(this.options.cacheDir, this.installed)
  }

  dispose(): void { this.lifetime.abort() }

  private isDisposed(): boolean { return this.lifetime.signal.aborted }

  private setState(next: DesktopUpdateState): DesktopUpdateState {
    if (!this.isDisposed()) {
      this.state = next
      this.publish(next)
    }
    return next
  }

  private async read(): Promise<DesktopUpdateState> {
    try {
      const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15_000)])
      const response = await this.request(this.versionUrl, { signal, cache: 'no-store' })
      if (!response.ok) {
        await response.body?.cancel()
        const message = response.status === 404
          ? 'GitHub Latest Release does not include the Desktop version file for this platform'
          : `GitHub release version returned HTTP ${response.status}`
        return {
          phase: 'error', failedOperation: 'check', message,
          ...(response.status === 404 ? { checkFailure: 'missing-version' as const } : {}),
        }
      }
      const version = (await response.text()).trim()
      if (version !== valid(version)) {
        return {
          phase: 'error', failedOperation: 'check', checkFailure: 'invalid-version',
          message: 'GitHub release has an invalid Desktop version',
        }
      }
      return gt(version, this.installed) ? { phase: 'available', version } : { phase: 'idle' }
    } catch (error) {
      return {
        phase: 'error', failedOperation: 'check', checkFailure: 'network',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  private async performDownload(version: string, options: ForkReleaseUpdateOptions): Promise<DesktopUpdateState> {
    const versionDir = join(options.cacheDir, version)
    const installerPath = join(versionDir, options.asset.assetName)
    const partPath = `${installerPath}.part`
    this.prepared = undefined
    this.setState({ phase: 'downloading', version, percent: 0 })

    const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    const idleController = new AbortController()
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    const resetIdle = (): void => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => { idleController.abort(new Error('ETIMEDOUT: download stream stalled')) }, idleTimeoutMs)
    }

    let writer: ReturnType<typeof createWriteStream> | undefined
    try {
      await mkdir(versionDir, { recursive: true })
      const signal = AbortSignal.any([this.lifetime.signal, idleController.signal])
      resetIdle()
      const response = await this.request(options.asset.installerUrl(version), { signal, cache: 'no-store' })
      if (!response.ok || response.body === null) {
        await response.body?.cancel()
        throw new Error(`GitHub release download returned HTTP ${response.status}`)
      }
      const totalHeader = response.headers.get('content-length')
      const expectedBytes = totalHeader !== null && /^\d+$/u.test(totalHeader.trim()) ? Number(totalHeader.trim()) : undefined

      writer = createWriteStream(partPath)
      const hasher = createHash('sha256')
      const reader = response.body.getReader()
      let received = 0
      let lastPercent = 0

      for (;;) {
        resetIdle()
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        hasher.update(value)
        await writeChunk(writer, value)
        if (expectedBytes !== undefined && expectedBytes > 0) {
          const percent = Math.min(99, Math.floor((received / expectedBytes) * 100))
          if (percent > lastPercent) {
            lastPercent = percent
            this.setState({ phase: 'downloading', version, percent })
          }
        }
      }

      clearTimeout(idleTimer)
      idleTimer = undefined
      await closeStream(writer)
      writer = undefined

      if (received === 0) throw new Error('desktop update: downloaded installer is empty')
      if (expectedBytes !== undefined && received !== expectedBytes) {
        throw new Error(`desktop update: incomplete download (${received} of ${expectedBytes} bytes)`)
      }
      await rename(partPath, installerPath)
      if (this.isDisposed()) return this.state

      this.setState({ phase: 'verifying', version, percent: 100 })
      const actualDigest = hasher.digest('hex')
      await this.verifyChecksum(version, options, actualDigest)
      if (this.isDisposed()) return this.state

      const prepared = await this.preparePlatformPayload(version, installerPath, versionDir, options)
      if (this.isDisposed()) return this.state

      this.prepared = prepared
      await this.pruneOlderVersions(options.cacheDir, version)
      return this.setState({ phase: 'ready', version })
    } catch (error) {
      clearTimeout(idleTimer)
      if (writer !== undefined) {
        writer.destroy()
      }
      await rm(partPath, { force: true }).catch((_cleanupPart: unknown) => {
        // Best-effort removal of incomplete partial download.
      })
      await rm(installerPath, { force: true }).catch((_cleanupFile: unknown) => {
        // Best-effort removal of unverified installer payload.
      })
      if (this.isDisposed()) return this.state
      const details = downloadFailureDetails(error)
      return this.setState({
        phase: 'error',
        version,
        failedOperation: 'download',
        message: error instanceof Error ? error.message : String(error),
        ...details,
      })
    } finally {
      clearTimeout(idleTimer)
    }
  }

  private async verifyChecksum(version: string, options: ForkReleaseUpdateOptions, actualDigest: string): Promise<void> {
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15_000)])
    let response: Response
    try {
      response = await this.request(options.asset.sha256Url(version), { signal, cache: 'no-store' })
    } catch (_checksumFetchFailed) {
      // Checksum metadata is optional for releases that did not publish a sidecar file.
      return
    }
    if (response.status === 404) {
      await response.body?.cancel()
      return
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`desktop update: SHA-256 checksum fetch returned HTTP ${response.status}`)
    }
    const expectedDigest = parseSha256Checksum(await response.text(), options.asset.assetName)
    if (expectedDigest === null) {
      throw new Error('desktop update: release SHA-256 checksum file is malformed')
    }
    if (expectedDigest !== actualDigest) {
      throw new Error('desktop update: downloaded installer failed SHA-256 verification')
    }
  }

  private async preparePlatformPayload(
    version: string,
    installerPath: string,
    versionDir: string,
    options: ForkReleaseUpdateOptions,
  ): Promise<PreparedForkUpdate> {
    if (options.asset.platform === 'win-x64') {
      await verifyWindowsPeHeader(installerPath)
      return { version, installerPath, mode: 'auto-replace' }
    }
    const execPath = options.execPath ?? process.execPath
    const targetAppPath = await (options.canAutoReplaceMac ?? canAutoReplaceMacApp)(execPath)
    if (targetAppPath === null) {
      return { version, installerPath, mode: 'open-installer' }
    }
    try {
      const stagedAppPath = await (options.stageMacDmg ?? stageMacAppFromDmg)(installerPath, join(versionDir, 'staged'))
      return { version, installerPath, mode: 'auto-replace', stagedAppPath, targetAppPath }
    } catch (_stageError) {
      // Fall back to opening the verified DMG when mounting or staging fails on this macOS host.
      return { version, installerPath, mode: 'open-installer' }
    }
  }

  private async performInstall(prepared: PreparedForkUpdate, options: ForkReleaseUpdateOptions): Promise<DesktopUpdateState> {
    if (prepared.mode === 'open-installer') {
      const openError = await options.openInstaller(prepared.installerPath)
      if (openError !== '') {
        return this.setState({
          phase: 'error',
          version: prepared.version,
          failedOperation: 'install',
          message: openError,
        })
      }
      return this.setState({ phase: 'ready', version: prepared.version })
    }

    this.setState({ phase: 'installing', version: prepared.version })
    let handoffStarted = false
    try {
      if (!await options.beforeRestart(prepared.version)) {
        return this.setState({ phase: 'ready', version: prepared.version })
      }
      handoffStarted = true
      const launcher = options.spawnInstaller ?? spawnDetachedInstaller
      if (options.asset.platform === 'win-x64') {
        await launcher(prepared.installerPath, ['--updated', '/S', '--force-run'])
      } else {
        if (prepared.stagedAppPath === undefined || prepared.targetAppPath === undefined) {
          throw new Error('desktop update: macOS staged application bundle is missing')
        }
        const scriptPath = join(dirname(prepared.installerPath), 'apply-update.sh')
        const backupPath = join(dirname(prepared.targetAppPath), `.${basename(prepared.targetAppPath)}.old-${process.pid}`)
        await writeFile(scriptPath, buildMacAutoReplaceScript(), { encoding: 'utf8', mode: 0o700 })
        await chmod(scriptPath, 0o700).catch((_chmodError: unknown) => {
          // Windows unit tests running macOS branch mocks do not support POSIX chmod bits.
        })
        await launcher('/bin/sh', [
          scriptPath,
          String(process.pid),
          prepared.stagedAppPath,
          prepared.targetAppPath,
          backupPath,
          prepared.installerPath,
        ])
      }
      options.quitApp()
      return this.state
    } catch (error) {
      if (handoffStarted) options.onInstallHandoffFailed?.()
      return this.setState({
        phase: 'error',
        version: prepared.version,
        failedOperation: 'install',
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof DesktopUpdatePreparationError ? {
          preparationFailure: error.kind,
          ...(error.technicalDetails === undefined ? {} : { technicalDetails: error.technicalDetails }),
        } : {}),
      })
    }
  }

  private async pruneOlderVersions(cacheDir: string, keepVersion: string): Promise<void> {
    let entries: string[]
    try {
      entries = await readdir(cacheDir)
    } catch (_pruneReadError) {
      // Cache pruning is best-effort and must not fail a verified download.
      return
    }
    await Promise.all(entries
      .filter(entry => entry !== keepVersion)
      .map(entry => rm(join(cacheDir, entry), { recursive: true, force: true }).catch((_pruneEntryError: unknown) => {
        // Best-effort cleanup of superseded version folders.
      })))
  }
}

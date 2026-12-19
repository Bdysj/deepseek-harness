import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { DesktopUpdateState } from '../src/ipc.ts'
import {
  buildMacAutoReplaceScript,
  extractHdiutilMountPoint,
  forkReleaseAsset,
  GithubReleaseCheck,
  parseSha256Checksum,
  pruneInstalledForkUpdates,
  resolveMacAppBundlePath,
} from '../src/github-release.ts'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

async function makeCacheDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-fork-update-'))
  tempDirs.push(dir)
  return dir
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

function streamedResponse(chunks: readonly Uint8Array[], contentLength?: number): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  const headers = new Headers()
  if (contentLength !== undefined) headers.set('content-length', String(contentLength))
  return new Response(body, { status: 200, headers })
}

it('checks the fork release for the installed platform and pins the download to the newer version', async () => {
  const asset = forkReleaseAsset('win-x64')
  const request = vi.fn<typeof fetch>().mockImplementation(async () => new Response('0.3.0-rc.3.20261217.2\n'))
  const publish = vi.fn()
  const check = new GithubReleaseCheck('0.3.0-rc.3.20261217.1', asset.versionUrl, publish, request)
  await expect(check.check()).resolves.toEqual({ phase: 'available', version: '0.3.0-rc.3.20261217.2' })
  expect(request).toHaveBeenCalledExactlyOnceWith(
    'https://github.com/Bdysj/deepseek-harness/releases/latest/download/desktop-win-x64.version',
    { signal: expect.any(AbortSignal), cache: 'no-store' },
  )
  expect(publish).toHaveBeenCalledExactlyOnceWith(check.state)
  expect(check.info).toEqual({
    repository: 'Bdysj/deepseek-harness', installedVersion: '0.3.0-rc.3.20261217.1', checkedAt: expect.any(Number),
  })
  expect(asset.installerUrl('0.3.0-rc.3.20261217.2')).toBe(
    'https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.0-rc.3.20261217.2/Deepshit-Harness-win-x64.exe',
  )
  expect(asset.sha256Url('0.3.0-rc.3.20261217.2')).toBe(
    'https://github.com/Bdysj/deepseek-harness/releases/download/desktop-v0.3.0-rc.3.20261217.2/desktop-win-x64.sha256',
  )
  expect(forkReleaseAsset('mac-arm64').installerUrl('0.3.1')).toContain('/desktop-v0.3.1/Deepshit-Harness-mac-arm64.dmg')
})

it('uses semantic version precedence and reports a malformed version only on a manual check', async () => {
  const publish = vi.fn()
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('0.3.0-rc.3.20261217.2'))
    .mockImplementation(async () => new Response('bad-version'))
  const check = new GithubReleaseCheck('0.3.0-rc.3.20261217.10', forkReleaseAsset('mac-arm64').versionUrl, publish, request)
  await expect(check.check()).resolves.toEqual({ phase: 'idle' })
  await expect(check.check()).resolves.toMatchObject({ phase: 'error' })
  expect(check.state).toEqual({ phase: 'idle' })
  await expect(check.check(true)).resolves.toMatchObject({ phase: 'error', failedOperation: 'check', checkFailure: 'invalid-version' })
  expect(publish).toHaveBeenCalledTimes(2)
})

it('distinguishes missing platform metadata from a network failure on retry', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockRejectedValueOnce(new TypeError('fetch failed'))
  const publish = vi.fn()
  const check = new GithubReleaseCheck('1.0.0', forkReleaseAsset('win-x64').versionUrl, publish, request)
  expect(check.info.checkedAt).toBeUndefined()
  await expect(check.check(true)).resolves.toMatchObject({ phase: 'error', checkFailure: 'missing-version' })
  await expect(check.check(true)).resolves.toMatchObject({ phase: 'error', checkFailure: 'network' })
  expect(request).toHaveBeenCalledTimes(2)
  expect(publish).toHaveBeenCalledTimes(2)
})

it('parses checksum files, resolves replaceable macOS bundles, and extracts DMG mount points', () => {
  const hex = 'a'.repeat(64)
  expect(parseSha256Checksum(`${hex}  Deepshit-Harness-win-x64.exe\n`, 'Deepshit-Harness-win-x64.exe')).toBe(hex)
  expect(parseSha256Checksum(`${hex.toUpperCase()} *Deepshit-Harness-mac-arm64.dmg`, 'Deepshit-Harness-mac-arm64.dmg')).toBe(hex)
  expect(parseSha256Checksum(`${hex}  other.exe`, 'Deepshit-Harness-win-x64.exe')).toBeNull()
  expect(parseSha256Checksum('not-a-hash', 'Deepshit-Harness-win-x64.exe')).toBeNull()

  expect(resolveMacAppBundlePath('/Applications/DeepShit Harness.app/Contents/MacOS/DeepShit Harness'))
    .toBe('/Applications/DeepShit Harness.app')
  expect(resolveMacAppBundlePath('/Volumes/DeepShit Harness/DeepShit Harness.app/Contents/MacOS/DeepShit Harness')).toBeNull()
  expect(resolveMacAppBundlePath('/private/var/folders/x/AppTranslocation/abc/d/DeepShit Harness.app/Contents/MacOS/DeepShit Harness')).toBeNull()

  const plist = '<dict><key>mount-point</key>\n<string>/Volumes/DeepShit &amp; Harness</string></dict>'
  expect(extractHdiutilMountPoint(plist)).toBe('/Volumes/DeepShit & Harness')
  expect(extractHdiutilMountPoint('<dict></dict>')).toBeNull()

  const script = buildMacAutoReplaceScript()
  expect(script).not.toContain('\r')
  expect(script).toContain('OLD_PID="$1"')
  expect(script).toContain('open -n "$TARGET_APP" --args --updated')
})

it('downloads, verifies SHA-256, prunes older cache, and silently installs on Windows', async () => {
  const cacheDir = await makeCacheDir()
  await mkdir(join(cacheDir, '0.3.0-rc.3.20261217.1'), { recursive: true })
  const asset = forkReleaseAsset('win-x64')
  const part1 = Buffer.from('MZ' + 'a'.repeat(48))
  const part2 = Buffer.from('b'.repeat(50))
  const payload = Buffer.concat([part1, part2])
  const digest = createHash('sha256').update(payload).digest('hex')
  const states: DesktopUpdateState[] = []
  const request = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = requestUrl(input)
    if (url === asset.installerUrl('0.3.0-rc.3.20261218.6.1')) return streamedResponse([part1, part2], payload.byteLength)
    if (url === asset.sha256Url('0.3.0-rc.3.20261218.6.1')) return new Response(`${digest}  ${asset.assetName}\n`)
    return new Response(null, { status: 404 })
  })
  const beforeRestart = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const quitApp = vi.fn()
  const spawnInstaller = vi.fn(async () => {})
  const updater = new GithubReleaseCheck('0.3.0-rc.3.20261218.5.1', asset.versionUrl, (state) => { states.push(state) }, request, {
    asset,
    cacheDir,
    beforeRestart,
    quitApp,
    openInstaller: vi.fn(async () => ''),
    spawnInstaller,
  })

  await expect(updater.download('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })
  expect(updater.installMode).toBe('auto-replace')
  expect(states.some(state => state.phase === 'downloading' && state.percent === 50)).toBe(true)
  expect(states.some(state => state.phase === 'verifying' && state.percent === 100)).toBe(true)
  expect(await readdir(cacheDir)).toEqual(['0.3.0-rc.3.20261218.6.1'])
  // Background checks do not overwrite an already-ready download.
  await expect(updater.check()).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })

  // Declining confirmation keeps the ready state for later restart.
  await expect(updater.install('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })
  expect(spawnInstaller).not.toHaveBeenCalled()
  expect(quitApp).not.toHaveBeenCalled()

  // Confirming runs silent NSIS replacement with auto-relaunch and quits cleanly.
  await expect(updater.install('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'installing', version: '0.3.0-rc.3.20261218.6.1' })
  expect(spawnInstaller).toHaveBeenCalledExactlyOnceWith(
    join(cacheDir, '0.3.0-rc.3.20261218.6.1', asset.assetName),
    ['--updated', '/S', '--force-run'],
  )
  expect(quitApp).toHaveBeenCalledOnce()
})

it('rejects a corrupt SHA-256 download and cleans up the partial file', async () => {
  const cacheDir = await makeCacheDir()
  const asset = forkReleaseAsset('win-x64')
  const payload = Buffer.from('MZcorrupted-binary')
  const request = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = requestUrl(input)
    if (url === asset.installerUrl('0.3.0-rc.3.20261218.6.1')) return streamedResponse([payload], payload.byteLength)
    if (url === asset.sha256Url('0.3.0-rc.3.20261218.6.1')) return new Response(`${'0'.repeat(64)}  ${asset.assetName}\n`)
    return new Response(null, { status: 404 })
  })
  const updater = new GithubReleaseCheck('0.3.0-rc.3.20261218.5.1', asset.versionUrl, () => {}, request, {
    asset,
    cacheDir,
    beforeRestart: vi.fn(async () => true),
    quitApp: vi.fn(),
    openInstaller: vi.fn(async () => ''),
  })

  const result = await updater.download('0.3.0-rc.3.20261218.6.1')
  expect(result).toMatchObject({ phase: 'error', failedOperation: 'download', version: '0.3.0-rc.3.20261218.6.1' })
  await expect(stat(join(cacheDir, '0.3.0-rc.3.20261218.6.1', asset.assetName))).rejects.toThrow()
})

it('auto-replaces writable macOS bundles from staged DMG and falls back to opening DMG when non-writable', async () => {
  const cacheDir = await makeCacheDir()
  const asset = forkReleaseAsset('mac-arm64')
  const payload = Buffer.from('fake-dmg-bytes')
  const request = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = requestUrl(input)
    if (url === asset.installerUrl('0.3.0-rc.3.20261218.6.1')) return streamedResponse([payload], payload.byteLength)
    return new Response(null, { status: 404 })
  })

  const spawnInstaller = vi.fn<(command: string, args: readonly string[]) => Promise<void>>(async () => {})
  const quitApp = vi.fn()
  const autoUpdater = new GithubReleaseCheck('0.3.0-rc.3.20261218.5.1', asset.versionUrl, () => {}, request, {
    asset,
    cacheDir,
    execPath: '/Applications/DeepShit Harness.app/Contents/MacOS/DeepShit Harness',
    beforeRestart: vi.fn(async () => true),
    quitApp,
    openInstaller: vi.fn(async () => ''),
    spawnInstaller,
    canAutoReplaceMac: async () => '/Applications/DeepShit Harness.app',
    stageMacDmg: async (_dmg, stageDir) => join(stageDir, 'DeepShit Harness.app'),
  })

  await expect(autoUpdater.download('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })
  expect(autoUpdater.installMode).toBe('auto-replace')
  await autoUpdater.install('0.3.0-rc.3.20261218.6.1')
  expect(spawnInstaller).toHaveBeenCalledOnce()
  const firstCall = spawnInstaller.mock.calls[0]
  expect(firstCall).toBeDefined()
  if (firstCall === undefined) return
  const [command, args] = firstCall
  expect(command).toBe('/bin/sh')
  expect(args[2]).toBe(join(cacheDir, '0.3.0-rc.3.20261218.6.1', 'staged', 'DeepShit Harness.app'))
  expect(args[3]).toBe('/Applications/DeepShit Harness.app')
  expect(await readFile(args[0] ?? '', 'utf8')).toContain('mv "$TARGET_APP" "$BACKUP_APP"')
  expect(quitApp).toHaveBeenCalledOnce()

  // Non-writable macOS install location cleanly falls back to opening the downloaded DMG.
  const fallbackCache = await makeCacheDir()
  const openInstaller = vi.fn(async () => '')
  const fallbackQuit = vi.fn()
  const fallbackUpdater = new GithubReleaseCheck('0.3.0-rc.3.20261218.5.1', asset.versionUrl, () => {}, request, {
    asset,
    cacheDir: fallbackCache,
    beforeRestart: vi.fn(async () => true),
    quitApp: fallbackQuit,
    openInstaller,
    canAutoReplaceMac: async () => null,
  })
  await expect(fallbackUpdater.download('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })
  expect(fallbackUpdater.installMode).toBe('open-installer')
  await expect(fallbackUpdater.install('0.3.0-rc.3.20261218.6.1')).resolves.toEqual({ phase: 'ready', version: '0.3.0-rc.3.20261218.6.1' })
  expect(openInstaller).toHaveBeenCalledExactlyOnceWith(join(fallbackCache, '0.3.0-rc.3.20261218.6.1', asset.assetName))
  expect(fallbackQuit).not.toHaveBeenCalled()
})

it('reports install failure and invokes handoff rollback when spawning the installer fails', async () => {
  const cacheDir = await makeCacheDir()
  const asset = forkReleaseAsset('win-x64')
  const payload = Buffer.from('MZvalid-installer')
  const request = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = requestUrl(input)
    if (url === asset.installerUrl('0.3.0-rc.3.20261218.6.1')) return streamedResponse([payload], payload.byteLength)
    return new Response(null, { status: 404 })
  })
  const onInstallHandoffFailed = vi.fn()
  const quitApp = vi.fn()
  const updater = new GithubReleaseCheck('0.3.0-rc.3.20261218.5.1', asset.versionUrl, () => {}, request, {
    asset,
    cacheDir,
    beforeRestart: vi.fn(async () => true),
    quitApp,
    openInstaller: vi.fn(async () => ''),
    onInstallHandoffFailed,
    spawnInstaller: vi.fn(async () => { throw new Error('EACCES spawn blocked') }),
  })
  await updater.download('0.3.0-rc.3.20261218.6.1')
  const result = await updater.install('0.3.0-rc.3.20261218.6.1')
  expect(result).toMatchObject({ phase: 'error', failedOperation: 'install', message: 'EACCES spawn blocked' })
  expect(onInstallHandoffFailed).toHaveBeenCalledOnce()
  expect(quitApp).not.toHaveBeenCalled()
})

it('deletes installers of the installed and older versions after an update and keeps a newer pending one', async () => {
  const cacheDir = await makeCacheDir()
  for (const entry of ['0.3.0-rc.3.20261218.6.1', '0.3.0-rc.3.20261218.7.1', '0.3.0-rc.3.20261219.8.1', 'partial']) {
    await mkdir(join(cacheDir, entry, 'staged'), { recursive: true })
  }

  const removed = await pruneInstalledForkUpdates(cacheDir, '0.3.0-rc.3.20261218.7.1')

  expect(removed.sort()).toEqual(['0.3.0-rc.3.20261218.6.1', '0.3.0-rc.3.20261218.7.1', 'partial'])
  expect(await readdir(cacheDir)).toEqual(['0.3.0-rc.3.20261219.8.1'])
})

it('treats a missing update cache as nothing to delete', async () => {
  const cacheDir = join(await makeCacheDir(), 'never-created')

  expect(await pruneInstalledForkUpdates(cacheDir, '0.3.0-rc.3.20261218.7.1')).toEqual([])
})

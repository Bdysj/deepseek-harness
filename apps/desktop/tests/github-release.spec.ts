import { expect, it, vi } from 'vitest'
import { forkReleaseAsset, GithubReleaseCheck } from '../src/github-release.ts'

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

/** Validate local requests without launching a browser or reading any personal documents. */
import { Context } from '@deepseek-ai/cordis'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import { expect, it, onTestFinished, vi } from 'vitest'
import { desktopTarget } from '../src/desktop-targets.ts'

const config = { timeoutMs: 10000, graceMs: 1000, repaintMs: 100, readbacks: 2 }

it.each([
  { action: 'open_folder', name: '..' },
  { action: 'open_folder', name: 'a/b' },
  { action: 'open_url', url: 'file:///sample' },
  { action: 'open_url', url: 'https://example@example.com/' },
  { action: 'open_file', name: 'install.exe' },
])('rejects invalid requests before spawning a process %o', async (request) => {
  const spawn = vi.fn()
  await expect(desktopTarget({ spawn }, request, new AbortController().signal, config)).rejects.toThrow()
  expect(spawn).not.toHaveBeenCalled()
})

it.skipIf(!['win32', 'darwin'].includes(process.platform))('queries the registered HTTPS handler without opening a page', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SubprocessLocal)
  const result = await desktopTarget(ctx.subprocess, { action: 'resolve_browser', url: 'https://example.com' },
    new AbortController().signal, config)
  expect(['handler', 'unavailable']).toContain(result.status)
  if (result.status === 'handler') expect(result.path).toBeTruthy()
})

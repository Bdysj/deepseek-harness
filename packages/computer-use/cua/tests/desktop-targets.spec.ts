/** Validate local requests without launching a browser or reading any personal documents. */
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SubprocessLocal from '@deepseek-ai/dsh-subprocess-local'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { expect, it, onTestFinished, vi } from 'vitest'
import { desktopTarget } from '../src/desktop-targets.ts'

const config = { timeoutMs: 10000, graceMs: 1000, repaintMs: 100, readbacks: 2 }

it.each([
  { action: 'open_folder', name: '..' },
  { action: 'open_folder', name: 'a/b' },
  { action: 'open_url', url: 'file:///sample' },
  { action: 'open_url', url: 'https://example@example.com/' },
  { action: 'open_file', name: 'install.exe' },
  { action: 'open_file', name: 'report' },
  { action: 'open_file', path: 'notes.txt' },
  { action: 'open_file', path: '\\\\server\\share\\notes.txt' },
  { action: 'open_file', path: '//server/share/notes.txt' },
  { action: 'open_file', path: process.platform === 'win32' ? 'C:\\notes.txt:hidden.txt' : '/tmp/run.sh' },
  { action: 'open_file', path: process.platform === 'win32' ? 'C:\\run.ps1' : '/tmp/run.command' },
  { action: 'open_file', path: process.platform === 'win32' ? 'C:\\a.txt' : '/tmp/a.txt', name: 'a.txt' },
  { action: 'open_file' },
])('rejects invalid requests before spawning a process %o', async (request) => {
  const spawn = vi.fn()
  await expect(desktopTarget({ spawn }, request, new AbortController().signal, config)).rejects.toThrow()
  expect(spawn).not.toHaveBeenCalled()
})

it('sends a validated request with its limits to a connected helper and checks the reply', async () => {
  const native = vi.fn<(request: Record<string, JsonValue>) => Promise<JsonValue>>(async () => ({ status: 'dispatched', matches: [] }))
  const signal = new AbortController().signal
  expect(await desktopTarget({ native }, { action: 'open_url', url: 'https://example.com/a b' }, signal, config)).toEqual({ status: 'dispatched', matches: [] })
  await desktopTarget({ native }, { action: 'open_file', name: 'notes.txt', path: undefined }, signal, config)
  expect(native.mock.calls.map(([request]) => request)).toEqual([
    { action: 'open_url', url: 'https://example.com/a%20b', delay: 100, attempts: 2 },
    { action: 'open_file', location: 'desktop', name: 'notes.txt', delay: 100, attempts: 2 },
  ])
  expect(native.mock.calls[1]?.[0]).not.toHaveProperty('path')
  await expect(desktopTarget({ native }, { action: 'open_file', name: 'install.exe' }, signal, config)).rejects.toThrow()
  expect(native).toHaveBeenCalledTimes(2)
  native.mockResolvedValueOnce({ status: 'started', matches: [] })
  await expect(desktopTarget({ native }, { action: 'find', name: 'notes' }, signal, config)).rejects.toThrow()
})

it.skipIf(process.platform !== 'darwin')('queries the registered HTTPS handler without opening a page', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SubprocessLocal)
  const result = await desktopTarget(ctx.subprocess, { action: 'resolve_browser', url: 'https://example.com' },
    new AbortController().signal, config)
  expect(['handler', 'unavailable']).toContain(result.status)
  if (result.status === 'handler') expect(result.path).toBeTruthy()
})

it.skipIf(process.platform !== 'darwin')('reports a missing absolute path without searching other folders', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SubprocessLocal)
  const path = join(tmpdir(), 'dsh-missing-' + randomUUID() + '.txt')
  expect(await desktopTarget(ctx.subprocess, { action: 'open_file', path }, new AbortController().signal, config))
    .toMatchObject({ status: 'not_found', matches: [] })
})

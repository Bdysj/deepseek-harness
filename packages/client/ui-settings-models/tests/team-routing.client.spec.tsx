// @vitest-environment jsdom
/** Runtime limits and tier choices share the model editor's profile revision. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { afterEach, expect, it, vi } from 'vitest'
import { TeamRouting } from '../src/client/TeamRouting.tsx'
import { en } from '../src/client/locales.ts'
import type { ModelsOperations } from '../src/client/operations.ts'

afterEach(cleanup)

it('keeps depth editable without routing and saves existing capacity with the same revision', async () => {
  const namespace: SettingsNamespaceView = {
    ns: 'subagent', schema: {}, value: { maxActiveSubagents: 6 }, user: {}, base: {},
    autoGenerate: true, applies: 'live', secrets: [], revision: 8,
  }
  const writeSettings = vi.fn<ModelsOperations['writeSettings']>(async () => ({ kind: 'written', view: namespace }))
  const refresh = vi.fn(async () => {})
  render(<TeamRouting state={{
    status: 'ready', error: null, credentialError: null, writable: true, rows: [], namespaces: new Map([['subagent', namespace]]),
  }} operations={{ writeSettings, storeCredential: vi.fn(), removeCredential: vi.fn(), discoverModels: vi.fn() }}
  refresh={refresh} t={key => en[key]} />)
  const depth = screen.getByRole('spinbutton', { name: en.maxDepth })
  expect(depth.getAttribute('value')).toBe('1')
  expect(screen.getByRole('spinbutton', { name: en.maxActiveSubagents }).getAttribute('value')).toBe('6')
  fireEvent.change(depth, { target: { value: '-1' } })
  const apply = screen.getByRole('button', { name: en.apply })
  expect(apply.hasAttribute('disabled')).toBe(true)
  fireEvent.change(depth, { target: { value: '3' } })
  fireEvent.click(apply)
  await waitFor(() => { expect(refresh).toHaveBeenCalledOnce() })
  expect(writeSettings).toHaveBeenCalledWith('subagent', expect.arrayContaining([
    { op: 'set', path: ['maxDepth'], value: 3 }, { op: 'set', path: ['maxActiveSubagents'], value: 6 },
  ]), 8)
})

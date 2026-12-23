import { describe, expect, it } from 'vitest'
import { resolveRouteModels } from '../src/catalog.ts'

const defaults = { defaultContextWindow: 128_000, defaultMaxTokens: 8192, defaultInput: ['text'] as ('text' | 'image')[] }

function model(provider: string, id: string, extra: Record<string, unknown> = {}) {
  const [resolved] = resolveRouteModels({ provider, models: [{ id }], ...defaults, ...extra }).models
  if (resolved === undefined) throw new Error(`no model resolved for ${id}`)
  return resolved
}

describe('reasoning effort on third-party base URLs', () => {
  it('sends a catalog model\'s effort in the top-level field when served by a gateway', () => {
    const served = model('anthropic', 'claude-opus-5-5', { baseURL: 'https://llm.example.test' })
    expect(served.compat).toMatchObject({ forceAdaptiveThinking: true, supportsMidConvoEffort: false })
    expect(model('openai', 'gpt-6.2-sol', { baseURL: 'https://llm.example.test/v1' }).compat)
      .toMatchObject({ supportsMidConvoEffort: false })
  })

  it('keeps effort markers on the vendor endpoint and when the profile states them', () => {
    expect(model('anthropic', 'claude-opus-5-5').compat).toMatchObject({ supportsMidConvoEffort: true })
    expect(model('anthropic', 'claude-opus-5-5', {
      baseURL: 'https://llm.example.test', compat: { supportsMidConvoEffort: true },
    }).compat).toMatchObject({ supportsMidConvoEffort: true })
  })

  it('takes reasoning settings from the catalog model a gateway name contains', () => {
    for (const id of ['claude-opus-5-5-thinking', 'anthropic/claude-opus-5-5']) {
      const served = model('my-gateway', id, { api: 'anthropic-messages', baseURL: 'https://llm.example.test' })
      expect(served.thinkingLevelMap).toMatchObject({ medium: 'medium', max: 'max' })
      expect(served.compat).toMatchObject({ forceAdaptiveThinking: true, supportsMidConvoEffort: false })
    }
  })

  it('does not match a shorter version inside a longer one', () => {
    const served = model('my-gateway', 'claude-sonnet-5-5', { api: 'anthropic-messages', baseURL: 'https://llm.example.test' })
    expect(served.id).toBe('claude-sonnet-5-5')
    expect(served.name).not.toMatch(/Sonnet 5$/u)
  })

  it('offers standard levels for an unknown model unless reasoning is turned off', () => {
    const unknown = model('my-gateway', 'house-model', { api: 'openai-completions', baseURL: 'https://llm.example.test/v1' })
    expect(unknown.reasoning).toBe(true)
    expect(unknown.thinkingLevelMap).toMatchObject({ low: 'low', medium: 'medium', high: 'high', max: null })
    const [plain] = resolveRouteModels({
      provider: 'my-gateway', api: 'openai-completions', baseURL: 'https://llm.example.test/v1',
      models: [{ id: 'house-model', reasoningEfforts: false }], ...defaults,
    }).models
    expect(plain?.reasoning).toBe(false)
  })

  it('sends declared xhigh or max as an Anthropic effort for a model no catalog describes', () => {
    const served = (extra: Record<string, unknown>) => {
      const [resolved] = resolveRouteModels({
        provider: 'my-gateway', api: 'anthropic-messages', baseURL: 'https://llm.example.test',
        models: [{ id: 'fixture-model-full', ...extra }], ...defaults,
      }).models
      return resolved
    }
    const levels = { low: 'low', medium: 'medium', high: 'high' }
    const full = served({ reasoningEfforts: { ...levels, xhigh: 'xhigh', max: 'max' } })
    expect(full?.thinkingLevelMap).toMatchObject({ ...levels, xhigh: 'xhigh', max: 'max', off: null })
    expect(full?.compat).toEqual({ forceAdaptiveThinking: true })
    expect(served({ reasoningEfforts: levels })?.compat).toBeUndefined()
    expect(served({ reasoningEfforts: { ...levels, max: 'max' }, compat: { forceAdaptiveThinking: false } })?.compat)
      .toEqual({ forceAdaptiveThinking: false })
  })
})

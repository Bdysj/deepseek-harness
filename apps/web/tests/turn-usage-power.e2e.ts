// Web e2e scenario: completed-Turn usage renders the live heartbeat wave pill and
// five-tier power-plant dialog stage with continuous fractional intensity bars.
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { createSystemMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, seedSession, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { openSettings, saveFailureShot } from './support.ts'

const SEED_ID = 'turn-usage-power-web-e2e'

/**
 * Generate two closed turns covering Tier 4 fractional intensity (1.0M -> 3.5/5.0)
 * and Tier 5 city blackout (7.3M -> 4.8/5.0).
 * @returns session.jsonl text for {@link seedSession}.
 */
function buildSeed(): string {
  const lines = [JSON.stringify({
    type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}',
    createdAt: 1784974100000, cwd: '{{cwd}}/workspace', isSeeded: false, delegationDepth: 0,
  })]
  let seq = 0
  let time = 1784974100000
  const at = (event: Record<string, unknown>): void => {
    lines.push(JSON.stringify({ ...event, seq: seq++, time: time++ }))
  }

  at({ type: 'turn/start', data: { turn: 1 } })
  at({ type: 'step/start', data: { turn: 1, step: 1 } })
  at({ type: 'system/message', data: { turn: 1, step: 1, message: createSystemMessage('') }, surfaceOp: 'append' })
  at({
    type: 'user/message',
    data: {
      id: '00000000-0000-4000-9000-000000000001',
      role: 'user',
      content: [{ type: 'text', text: 'turn 1 overload' }],
      source: { kind: 'user' },
    },
    surfaceOp: 'append',
  })
  at({
    type: 'assistant/message',
    data: {
      stream: [],
      turn: 1,
      step: 1,
      message: {
        id: '00000000-0000-4000-8000-000000000001',
        role: 'assistant',
        content: [{ type: 'text', text: 'First reply settled.' }],
        source: { kind: 'model', provider: 'anthropic', model: 'claude-opus-5-5' },
      },
      usage: { inputTokens: 200_000, cacheReadTokens: 100_000, cacheWriteTokens: 690_000, outputTokens: 10_000 },
    },
    surfaceOp: 'append',
  })
  at({ type: 'step/end', data: { turn: 1, step: 1 } })
  at({ type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })

  at({ type: 'turn/start', data: { turn: 2 } })
  at({ type: 'step/start', data: { turn: 2, step: 1 } })
  at({
    type: 'user/message',
    data: {
      id: '00000000-0000-4000-9000-000000000002',
      role: 'user',
      content: [{ type: 'text', text: 'turn 2 blackout' }],
      source: { kind: 'user' },
    },
    surfaceOp: 'append',
  })
  at({
    type: 'assistant/message',
    data: {
      stream: [],
      turn: 2,
      step: 1,
      message: {
        id: '00000000-0000-4000-8000-000000000002',
        role: 'assistant',
        content: [{ type: 'text', text: 'Second reply settled.' }],
        source: { kind: 'model', provider: 'anthropic', model: 'claude-opus-5-5' },
      },
      usage: { inputTokens: 36, cacheReadTokens: 6_477_573, cacheWriteTokens: 834_361, outputTokens: 14_795 },
    },
    surfaceOp: 'append',
  })
  at({ type: 'step/end', data: { turn: 2, step: 1 } })
  at({ type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } })
  return `${lines.join('\n')}\n`
}

describe('web e2e: per-turn heartbeat wave and power-plant stage', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    if (webSnapshotMode() === 'record') throw new Error('turn-usage-power is a keyless assembled scenario')
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, buildSeed(), SEED_ID)
    browser = await chromium.launch()
    const context = await browser.newContext({ locale: 'zh-CN', colorScheme: 'dark', viewport: { width: 1120, height: 820 } })
    page = await context.newPage()
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('animates the heartbeat wave pill and power-plant dialog across tiers', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-turn-usage-power'))
    await page.locator('[role="treeitem"]').first().click()
    await page.locator('[role="treeitem"]').nth(1).click()

    const tier5Pill = page.locator('button[data-turn-tier="5"]')
    await tier5Pill.waitFor({ timeout: 15_000 })
    expect(await tier5Pill.getAttribute('aria-label')).toBe('用量 7.3M tok')
    expect(await tier5Pill.getAttribute('data-turn-tremble')).toBe('high')

    const waveCanvas = tier5Pill.locator('canvas[data-deepshit-turn-icon="5"]')
    await waveCanvas.waitFor()
    const waveFrame1 = await waveCanvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())
    await expect.poll(() => waveCanvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
      .not.toBe(waveFrame1)

    await tier5Pill.click()
    const dialog = page.getByRole('dialog', { name: '本轮用量' })
    const stage5 = dialog.locator('[data-deepshit-turn-stage="5"]')
    await stage5.waitFor()
    expect(await stage5.getAttribute('data-turn-score')).toBe('4.8')
    const stageCanvas = stage5.locator('canvas')
    const stageFrame1 = await stageCanvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())
    await expect.poll(() => stageCanvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
      .not.toBe(stageFrame1)
    expect(await dialog.getByText('7,326,765 tok', { exact: true }).isVisible()).toBe(true)
    await page.keyboard.press('Escape')

    const tier4Tail = page.locator('[data-turn-tail="1"]')
    await tier4Tail.hover()
    const tier4Pill = page.locator('button[data-turn-tier="4"]')
    await tier4Pill.waitFor()
    expect(await tier4Pill.getAttribute('data-turn-tremble')).toBe('med')
    await tier4Pill.click()
    const stage4 = page.getByRole('dialog', { name: '本轮用量' }).locator('[data-deepshit-turn-stage="4"]')
    await stage4.waitFor()
    expect(await stage4.getAttribute('data-turn-score')).toBe('3.5')
    expect(await stage4.textContent()).toContain('3.5 / 5.0')
    await page.keyboard.press('Escape')

    await openSettings(page, 'zh')
    const settings = page.getByRole('dialog', { name: '设置', exact: true })
    const sessionGoal = settings.getByRole('spinbutton', { name: '满级 Token 目标' })
    const turnMax = settings.getByRole('spinbutton', { name: '单轮 Token 最大值' })
    await expect.poll(() => sessionGoal.inputValue()).toBe('100')
    await expect.poll(() => turnMax.inputValue()).toBe('10')
    await turnMax.fill('1')
    const turnSave = settings.locator('form', { has: page.getByRole('spinbutton', { name: '单轮 Token 最大值' }) })
      .getByRole('button', { name: '保存', exact: true })
    await turnSave.click()
    await expect.poll(() => turnSave.isDisabled()).toBe(true)
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'hidden' })

    await tier4Tail.hover()
    const upgradedPill = tier4Tail.locator('button[data-turn-tier="5"]')
    await upgradedPill.waitFor()
    expect(await upgradedPill.getAttribute('data-turn-tremble')).toBe('high')
    await upgradedPill.click()
    const upgradedStage = page.getByRole('dialog', { name: '本轮用量' }).locator('[data-deepshit-turn-stage="5"]')
    await upgradedStage.waitFor()
    expect(await upgradedStage.getAttribute('data-turn-score')).toBe('5.0')
    expect(await upgradedStage.textContent()).toContain('5.0 / 5.0')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)
})

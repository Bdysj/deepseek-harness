// Automatic compaction preferences on the shipped Web stack.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import type { ReplayOverrideDoc } from '@deepseek-ai/dsh-llm-replay'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspaceZh, openSettings, saveFailureShot, ZH_BROWSER_LOCALE } from './support.ts'

it.skipIf(webSnapshotMode() === 'record')('updates live compaction preferences and restores the threshold after reload', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    replayFixture: fileURLToPath(new URL('./fixtures/model-badge/session.v4.jsonl', import.meta.url)),
    replayProvidersOnly: true,
    compareReplaySession: false,
  })
  const settingsDocument = () => readFile(join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml'), 'utf8').catch(() => '')
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    await page.goto(scaffold.authenticatedUrl)
    onTestFailed(() => saveFailureShot(page, 'web-e2e-compaction-settings'))
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    const card = dialog.getByRole('region', { name: '自动压缩上下文' })
    const toggle = card.getByRole('switch')
    const input = card.getByRole('spinbutton')
    const save = card.getByRole('button', { name: '保存', exact: true })
    const agent = scaffold.ctx.agents.list()[0]!
    const settings = agent.ctx.get('compactionSettings')
    expect(settings).toBeDefined()
    expect(scaffold.ctx.commands.list(agent).some(command => command.name === 'compact')).toBe(true)
    expect(await toggle.getAttribute('aria-checked', { timeout: 10000 })).toBe('true')
    expect(await input.inputValue()).toBe('80')
    await input.fill('19')
    expect(await save.isDisabled()).toBe(true)
    await input.fill('60.5')
    expect(await save.isDisabled()).toBe(true)
    await input.fill('101')
    expect(await save.isDisabled()).toBe(true)
    await input.fill('65')
    expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    await save.click()
    await expect.poll(() => settings?.thresholdRatio).toBe(0.65)
    await expect.poll(settingsDocument).toContain('thresholdPercent: 65')
    await toggle.click()
    await save.click()
    await expect.poll(() => settings?.enabled).toBe(false)
    expect(scaffold.ctx.commands.list(agent).some(command => command.name === 'compact')).toBe(true)
    await page.reload()
    await openSettings(page, 'zh')
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('false')
    expect(await card.textContent()).toContain('/compact')
    await toggle.click()
    expect(await input.inputValue()).toBe('65')
    await save.click()
    await expect.poll(() => settings?.enabled).toBe(true)
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 90000)

it.skipIf(webSnapshotMode() === 'record')('compacts only the open chat with automatic triggers off and preserves the draft', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-context-controls-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  const replayOverride = join(directory, 'replay.override.json')
  const replies: ReplayOverrideDoc = ['Recorded answer', 'Short history summary'].map(text => ({
    kind: 'chunks',
    chunks: [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text },
      { type: 'block-end', index: 0, block: { type: 'text', text } },
      { type: 'usage', usage: { inputTokens: 32000, outputTokens: 4 } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  }))
  await writeFile(replayOverride, JSON.stringify(replies))
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    replayFixture: join(directory, 'override-only.jsonl'), replayOverride, compareReplaySession: false, paceMs: 450,
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: ZH_BROWSER_LOCALE })
    onTestFailed(() => saveFailureShot(page, 'web-e2e-context-controls'))
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const input = page.locator('[data-composer-input]').first()
    const settled = scaffold.whenTurnSettled()
    await input.fill('Summarize this history. '.repeat(40))
    await input.press('Enter')
    await settled
    await input.fill('Unsent draft')
    await page.getByRole('button', { name: /^上下文已用/ }).click({ timeout: 10000 })
    const panel = page.getByRole('dialog', { name: '上下文已用' })
    const select = panel.getByRole('combobox', { name: '自动压缩' })
    const manual = panel.getByRole('button', { name: '立即压缩当前对话' })
    const settings = scaffold.ctx.compactionSettings
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect.poll(() => page.locator('body').evaluate(el => el.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => panel.textContent()).toContain('最近一次主模型请求')
    expect(await panel.textContent()).toContain('32,000')
    await panel.screenshot({ path: '.artifacts/r343-context.png' })
    expect(await select.inputValue({ timeout: 4000 })).toBe('80')
    await select.selectOption('custom')
    await panel.getByRole('spinbutton').fill('67')
    await panel.getByRole('button', { name: '应用' }).click()
    await expect.poll(() => settings.thresholdRatio).toBe(0.67)
    await select.selectOption('off')
    await expect.poll(() => settings.enabled).toBe(false)
    await manual.click({ timeout: 5000 })
    const session = scaffold.ctx.agents.list()[0]!.session
    const progress = panel.getByRole('button', { name: '正在压缩…' })
    await expect.poll(() => session.snapshotEvents().some(e => e.type === 'compaction/start')).toBe(true)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /^上下文已用/ }).click()
    expect(await progress.isDisabled({ timeout: 2000 })).toBe(true)
    await progress.evaluate((el) => { (el as HTMLButtonElement).click() })
    await expect.poll(() => session.snapshotEvents().filter(e => e.type === 'compaction/summary').length, { timeout: 8000 }).toBe(1)
    await expect.poll(() => manual.isEnabled({ timeout: 5000 })).toBe(true)
    expect(session.snapshotEvents().filter(e => e.type === 'command/run' && e.data.name === 'compact')).toHaveLength(1)
    expect(session.snapshotEvents().filter(e => e.type === 'turn/start')).toHaveLength(1)
    expect(await input.innerText()).toContain('Unsent draft')
    expect(settings.enabled).toBe(false)
    await page.keyboard.press('Escape')
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    const card = dialog.getByRole('region', { name: '自动压缩上下文' })
    await expect.poll(() => card.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    await card.getByRole('switch').click()
    expect(await card.getByRole('spinbutton').inputValue()).toBe('67')
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 90000)

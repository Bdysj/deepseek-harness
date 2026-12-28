// Global model settings and per-session team activation on the shipped Web stack.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspaceZh, dismissSessionPanel, openSettings, saveFailureShot, showSessionPanel, ZH_BROWSER_LOCALE } from './support.ts'

it.skipIf(webSnapshotMode() === 'record')('saves sparse global team levels through Models with and without the team board', async () => {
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
    onTestFailed(() => saveFailureShot(page, 'web-e2e-team-levels'))
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    const card = dialog.getByRole('region', { name: '动态分配子智能体模型' })
    const toggle = card.getByRole('switch', { name: '动态分配子智能体模型' })
    await toggle.click({ timeout: 10000 })
    const save = card.getByRole('button', { name: '保存', exact: true })
    expect(await save.isDisabled()).toBe(true)
    for (const level of [2, 5]) {
      await card.getByRole('combobox', { name: 'L' + String(level) + ' 模型', exact: true }).selectOption({ index: level === 2 ? 1 : 2 })
    }
    await card.getByRole('combobox', { name: /^L5 / }).last().selectOption('max', { timeout: 5000 })
    await card.getByRole('switch', { name: '允许自动降档' }).click()
    await save.click()
    await expect.poll(settingsDocument, { timeout: 10000 }).toContain('tierRouting: true')
    const agent = scaffold.ctx.agents.list()[0]!
    const policy = scaffold.ctx.subagents.tierPolicy()
    expect(policy?.tiers.map(tier => tier.level)).toEqual([2, 5])
    expect(policy?.tiers[1]?.reasoningEffort).toBe('max')
    expect(policy?.downgrade).toBe(true)
    for (const enabled of [false, true, false]) {
      await scaffold.ctx.agentTeams.setEnabled(agent, enabled)
      expect(Boolean(scaffold.ctx.tools.get('team_task_list', agent))).toBe(enabled)
      expect(scaffold.ctx.tools.get('list_subagent_models', agent)).toBeUndefined()
      expect(scaffold.ctx.tools.get('workflow', agent)?.description).toContain('allowed: 2, 5')
      for (const name of ['subagent', 'subagent_fork', 'send_message']) {
        const parameters = scaffold.ctx.tools.get(name, agent)?.parameters
        expect(parameters).toHaveProperty('properties.level.enum', [2, 5])
        expect(parameters).not.toHaveProperty('properties.model')
        expect(parameters).not.toHaveProperty('properties.reasoning_effort')
      }
    }
    await page.reload()
    await openSettings(page, 'zh')
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    await expect.poll(() => toggle.getAttribute('aria-checked')).toBe('true')
    expect(await card.getByRole('combobox', { name: /^L5 / }).last().inputValue()).toBe('max')
    await toggle.click()
    await save.click()
    await expect.poll(settingsDocument, { timeout: 10000 }).not.toContain('tierRouting: true')
    expect(scaffold.ctx.subagents.tierPolicy()).toBeUndefined()
    await page.keyboard.press('Escape')
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 90000)

it.skipIf(webSnapshotMode() === 'record')('shows the actual approved level and effort of a regular Chat child in the panel', async () => {
  const fixture = fileURLToPath(new URL('../../../snapshots/web/live-interactions/session.v4.jsonl', import.meta.url))
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    replayFixture: fixture, replayChildFixtures: [fixture], compareReplaySession: false,
    replayProviders: [{
      id: 'deepseek-official', name: 'DeepSeek',
      models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', contextWindow: 128_000, reasoningEfforts: ['high', 'max'] }],
    }],
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    await page.goto(scaffold.authenticatedUrl)
    onTestFailed(() => saveFailureShot(page, 'web-e2e-team-level-hover'))
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const parent = scaffold.ctx.agents.list()[0]!
    const settled = scaffold.whenTurnSettled()
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    await input.fill('解释事件溯源。')
    await input.press('Enter')
    expect(await settled).toBe(parent.id)
    expect(scaffold.ctx.agentTeams.isEnabled(parent)).toBe(false)
    await scaffold.ctx.settings.mutate('subagent', [
      { op: 'set', path: ['tierRouting'], value: true },
      { op: 'set', path: ['modelTiers'], value: [
        { level: 4, provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'max' },
      ] },
    ])
    const label = '解释事件溯源'
    const child = await scaffold.ctx.subagents.startActivation({
      parent, provider: 'spawn', delivery: 'caller', label,
      level: 4, routingReason: '需要核对事件顺序和状态重建规则',
      signal: new AbortController().signal, prompt: [{ type: 'text', text: label }],
    })
    try {
      await child.result
    } finally {
      await child.dispose()
    }
    const panel = await showSessionPanel(page)
    await panel.locator('[data-activity-row]').filter({ hasText: label }).hover({ timeout: 10000 })
    const card = page.locator('[data-session-panel-details]')
    await card.waitFor({ timeout: 5000 })
    expect(await card.textContent()).toContain('上次使用模型 · L4 · deepseek-v4-flash · deepseek-official')
    expect(await card.textContent()).toContain('推理强度 · max')
    await page.locator('[data-composer-input]').first().hover()
    await dismissSessionPanel(page)
    await page.getByRole('tab', { name: '轨迹', exact: true }).click()
    const bar = page.locator('[data-trajectory-collaboration]')
    const summary = bar.locator('summary')
    await summary.waitFor({ timeout: 10000 })
    expect(await summary.textContent()).toContain('智能体协作 · 2')
    expect(await summary.textContent()).toContain('通信 0')
    expect(await summary.textContent()).toContain('L4 × 1')
    await summary.click()
    expect(await bar.innerText()).toContain('选档依据 · 需要核对事件顺序和状态重建规则')
    expect(await bar.innerText()).toContain('deepseek-official/deepseek-v4-flash · max')
    await scaffold.ctx.agentTeams.setEnabled(parent, true)
    const task = await scaffold.ctx.agentTeams.createTask(parent, { subject: '核对事件顺序', description: '验证重建结果' })
    await expect.poll(() => summary.textContent()).toContain('已完成任务 0/1')
    const claimed = await scaffold.ctx.agentTeams.updateTask(parent, {
      taskId: task.id, expectedRevision: task.revision, action: 'claim',
    })
    await scaffold.ctx.agentTeams.updateTask(parent, {
      taskId: task.id, expectedRevision: claimed.revision, action: 'complete',
    })
    await expect.poll(() => summary.textContent()).toContain('已完成任务 1/1')
    expect(await bar.innerText()).toContain('核对事件顺序')
    await page.screenshot({ path: fileURLToPath(new URL('../../../.artifacts/collab-light.png', import.meta.url)) })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 980, height: 820 })
    await bar.waitFor({ state: 'visible', timeout: 5000 })
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await bar.screenshot({ path: fileURLToPath(new URL('../../../.artifacts/collab-dark.png', import.meta.url)) })
    await page.setViewportSize({ width: 460, height: 820 })
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await summary.focus()
    await page.keyboard.press('Enter')
    expect(await bar.getAttribute('open')).toBeNull()
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 90000)

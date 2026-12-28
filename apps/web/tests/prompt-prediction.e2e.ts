/** Keyless replay through the settings dialog and the live Lexical editor. */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed } from 'vitest'
import { launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspaceZh, openSettings, saveFailureShot, ZH_BROWSER_LOCALE } from './support.ts'

it.skipIf(webSnapshotMode() === 'record').each(['Tab', 'Escape', 'click', 'prefix'])('predicts after a completed reply and handles %s', async (gesture) => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
    replayFixture: fileURLToPath(new URL('./fixtures/prompt-prediction/session.v4.jsonl', import.meta.url)),
    compareReplaySession: false, paceMs: 50,
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1320, height: 900 }, locale: ZH_BROWSER_LOCALE, colorScheme: 'dark' })
    await page.goto(scaffold.authenticatedUrl)
    onTestFailed(() => saveFailureShot(page, 'web-e2e-prediction'))
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    const card = dialog.getByRole('region', { name: '智能输入预测' })
    const toggle = card.getByRole('switch', { name: '智能输入预测' })
    await toggle.waitFor({ timeout: 8000 })
    expect(await toggle.getAttribute('aria-checked')).toBe('false')
    await toggle.click()
    await card.getByRole('switch', { name: '跨会话学习表达偏好' }).click()
    await card.getByRole('button', { name: '保存', exact: true }).click()
    await card.getByRole('status').waitFor({ timeout: 5000 })
    if (gesture === 'Tab') await card.screenshot({ path: '.artifacts/prediction-settings.png' })
    await page.keyboard.press('Escape')
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    const hint = page.locator('[data-input-prediction]')
    const settled = scaffold.whenTurnSettled()
    await input.fill('准备一个示例。')
    await input.press('Enter')
    await settled
    await hint.waitFor({ timeout: 7000 })
    expect(await hint.textContent()).toBe('可以，开始执行。Tab')
    expect((await input.innerText()).trim()).toBe('')
    if (gesture === 'Tab') await page.locator('[data-composer-card]').last().screenshot({ path: '.artifacts/prediction-composer.png' })
    if (gesture === 'prefix') await page.keyboard.insertText('可以')
    if (gesture === 'click') await hint.locator('kbd').click()
    else await input.press(gesture === 'prefix' ? 'Tab' : gesture)
    await hint.waitFor({ state: 'hidden', timeout: 3000 })
    await expect.poll(async () => (await input.innerText()).trim()).toBe(gesture === 'Escape' ? '' : '可以，开始执行。')
    if (gesture === 'Tab') {
      await input.press('Control+z')
      await expect.poll(async () => (await input.innerText()).trim()).toBe('')
    }
    const events = await scaffold.ctx.agents.list()[0]!.session.readEvents()
    expect(events.filter(event => event.type === 'turn/start')).toHaveLength(1)
    expect(events.some(event => event.type === 'session/prompt-prediction-request')).toBe(false)
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 60000)

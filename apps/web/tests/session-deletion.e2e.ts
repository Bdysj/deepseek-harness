/** Right-click deletion of a recorded Session through the shipped Web profile. */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { logPath } from '../../../packages/session/session-persistence-jsonl/src/format.ts'
import { launchWebScaffold, seedSession, watchConsole, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url))

it.skipIf(webSnapshotMode() === 'record')('deletes the selected Session and its scratch files after confirmation', async () => {
  const scaffold = await launchWebScaffold({})
  try {
    const target = await seedSession(scaffold, await readFile(FIXTURE, 'utf8'), 'right-click-delete-target')
    const projectFile = join(scaffold.workspaceCwd, 'keep.txt')
    await writeFile(projectFile, 'project result')
    const scratch = scaffold.ctx.sessionScratch.directoryOf(target)
    await mkdir(scratch, { recursive: true })
    await writeFile(join(scratch, 'intermediate.txt'), 'temporary')
    const targetLog = logPath(scaffold.persistenceRoot, scaffold.workspaceCwd, target, 'zstd')
    await stat(targetLog)

    const browser = await chromium.launch()
    try {
      const page = await newEnglishPage(browser)
      const tripwire = watchConsole(page)
      try {
        await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
        await connectFreshWorkspace(page, dirname(scaffold.workspaceCwd), basename(scaffold.workspaceCwd))
        const workspace = await scaffold.ctx.workspaceRegistry.resolveByPath(scaffold.workspaceCwd)
        if (workspace === undefined) throw new Error('workspace did not connect')
        await workspace.attachSession(target)
        await page.getByRole('treeitem').filter({ has: page.getByText('Untitled', { exact: true }) }).click()
        const { title } = await scaffold.ctx.sessionController.rename({ sessionId: target, title: 'Deletion fixture' })
        const row = page.getByRole('treeitem').filter({ has: page.getByText(title, { exact: true }) })
        await expect.poll(() => row.getAttribute('aria-selected')).toBe('true')

        const dialog = page.getByRole('dialog', { name: 'Permanently delete this session?' })
        const confirm = dialog.getByRole('button', { name: 'Delete', exact: true })
        const openMenu = async (): Promise<void> => {
          await row.click({ button: 'right' })
          await page.getByRole('menuitem', { name: 'Delete session', exact: true }).click()
          await expect.poll(() => confirm.isEnabled()).toBe(true)
        }
        await openMenu()
        expect(await dialog.getByText(/1 temporary file/).isVisible()).toBe(true)
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        expect(await row.isVisible()).toBe(true)
        await stat(targetLog)
        expect(await readFile(join(scratch, 'intermediate.txt'), 'utf8')).toBe('temporary')

        await openMenu()
        await confirm.click()
        await dialog.waitFor({ state: 'hidden' })
        await row.waitFor({ state: 'hidden' })
        expect(workspace.sessionIds).not.toContain(target)
        await expect(stat(targetLog)).rejects.toMatchObject({ code: 'ENOENT' })
        await expect(stat(scratch)).rejects.toMatchObject({ code: 'ENOENT' })
        expect(await readFile(projectFile, 'utf8')).toBe('project result')
        expect(tripwire.pageErrors).toEqual([])
      } catch (error) {
        await saveFailureShot(page, 'web-session-deletion')
        throw error
      }
    } finally {
      await browser.close()
    }
  } finally {
    await scaffold.close()
  }
})

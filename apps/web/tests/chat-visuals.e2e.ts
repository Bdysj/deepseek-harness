/** Replay rich assistant output offline unless public preview checks are explicitly enabled. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createLaunchEnvironmentSnapshot } from '@deepseek-ai/dsh-launch-environment'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, webSnapshotMode, watchConsole } from './scaffold.ts'
import { connectFreshWorkspaceZh, openSettings, ZH_BROWSER_LOCALE } from './support.ts'

const reply = [
  '### 花园管理中心',
  ...Array.from({ length: 120 }, (_, i) => '第 ' + String(i + 1) + ' 条记录。' + '旧会话正文。'.repeat(12)),
  '```html preview\n<html><style>body{background:#10221e;color:#e5eee8;font:15px system-ui;padding:24px}section{padding:18px;border-radius:14px;background:#213933;display:grid;gap:16px}button{padding:10px 18px;font:inherit;background:#a1ebbf;color:#173028;border:0;border-radius:8px}small{color:#a1ebbf;letter-spacing:3px}progress{accent-color:#9adcb0;width:100%}</style><body><small>GARDEN  /  01</small><h2>夜光花园</h2><section><b>角色数值　·　薄荷草</b>生命值　80 / 100<progress value="80" max="100"></progress><button onclick="this.textContent=42">角色数值</button></section><img hidden src="https://example.org/tracker"><script>document.title="ran"</script></body></html>\n```',
  '```mermaid\nflowchart TD\nA[选择角色] --> B[修改属性]\nB --> C{数据有效?}\nC -->|是| D[保存角色]\nC -->|否| B\nD --> E[完成]\n```',
  '```chart\n{"type":"bar","x":["一月","二月","三月","四月"],"series":[{"name":"用户","data":[5,12,22,18]},{"name":"访问量","data":[14,20,26,36]}]}\n```',
  '```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 160"><circle cx="200" cy="80" r="48" fill="#30b59c"/></svg>\n```',
  '```html\n<div>ordinary example</div>\n```',
  '```chart\n{"type":"oops"}\n```',
  '```chart\n{"type":"bar","data":{"labels":["一月","二月","三月","四月"],"datasets":[{"label":"销售额","data":[12,25,18,36]}]}}\n```',
  '$$x^2 + y^2 = z^2$$',
  '[设计稿](./demo.html)',
  '[声音](./sample.wav)',
  '[演示视频](./sample.webm)',
  'https://youtu.be/abcdefghijk',
  'https://example.org/news',
  '地址：Kuala Lumpur City Centre, 50088 Kuala Lumpur',
  'GPS：3.1579, 101.7116',
  'https://www.google.com/maps/search/?api=1&query=Petronas+Twin+Towers+KLCC',
  '### 推荐视频',
  Array.from({ length: 10 }, (_, i) => String(i + 1) + '. [设计演示 ' + String(i + 1) + '](https://www.bilibili.com/video/BV1GJ411x7h' + String(i) + ')').join('\n'),
  '详情见 [链接](https://example.org/other)。',
  '[花园更新](https://x.com/example/status/12345)',
  '### 参考资料',
  '1. [论文](https://www.youtube.com/watch?v=ABcD123_4-5)',
  'https://example.org/reference',
].join('\n\n')

it.skipIf(webSnapshotMode() === 'record')('renders settled visuals and opens resources only on demand', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const directory = await mkdtemp(join(tmpdir(), 'dsh-visuals-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  const replayOverride = join(directory, 'replay.override.json')
  await writeFile(replayOverride, JSON.stringify([{ kind: 'chunks', chunks: [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: reply },
    { type: 'block-end', index: 0, block: { type: 'text', text: reply } },
    { type: 'usage', usage: { inputTokens: 123, outputTokens: 456 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ] }]))
  const scaffold = await launchWebScaffold({ replayFixture: join(directory, 'override-only.jsonl'),
    openInAppEnvironment: createLaunchEnvironmentSnapshot([{ source: 'process', values: {} }]),
    replayOverride, compareReplaySession: false, paceMs: 10 })
  onTestFinished(() => scaffold.close())
  const wave = Buffer.alloc(16044)
  wave.write('RIFF'); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(16000, 28); wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(wave.length - 44, 40)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, locale: ZH_BROWSER_LOCALE, colorScheme: 'dark' })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  page.setDefaultTimeout(6000)
  const tripwire = watchConsole(page)
  let loads = 0
  let diagrams = 0
  page.on('request', (request) => {
    if (request.url().includes('/api/file')) loads++
    if (request.url().includes('client.diagram.js')) diagrams++
  })
  let live: { cover?: string; duration?: number } | undefined
  let players = 0
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    players++
    return route.fulfill({ body: '<p>Player</p>', contentType: 'text/html' })
  })
  const requests: string[] = []
  let leaks = 0
  await page.route('https://example.org/**', (route) => { leaks++; return route.abort() })
  const liveMap = process.env.DSH_CHECK_MAP === '1'
  if (!liveMap) {
    await page.route('https://www.google.com/maps**', route => route.fulfill({ body: '<b>KLCC</b>', contentType: 'text/html' }))
  }
  await page.route('**/api/link-preview', (route) => {
    const address = route.request().postData() ?? ''
    requests.push(address)
    if (address.includes('x.com/')) return route.fulfill({ status: 422 })
    if (live && route.request().postData()?.endsWith('BV1GJ411x7h7')) return route.fulfill({ json: live })
    return route.fulfill({ json: { title: 'Garden preview', description: 'Channel', duration: 213 } })
  })
  try {
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const endpoint = new URL('/api/link-preview', page.url()).href
    const invalid = { data: 'https://127.0.0.1/path' }
    expect((await page.request.post(endpoint, invalid)).status()).toBe(403)
    expect((await page.request.post(endpoint, { ...invalid, headers: { 'X-DSH-Link-Preview': '1' } })).status()).toBe(422)
    if (process.env.DSH_CHECK_BILI === '1') {
      const response = await page.request.post(endpoint, {
        data: 'https://www.bilibili.com/video/BV1GJ411x7h7', headers: { 'X-DSH-Link-Preview': '1' },
      })
      const result = response.ok() ? await response.json() as { cover?: string; duration?: number } : undefined
      console.log('Live Bilibili metadata', response.status(), result?.duration, result?.cover?.length)
      expect(response.status()).toBe(200)
      expect(result?.duration).toBe(213)
      expect(Boolean(result?.cover)).toBe(true)
      live = result
    }
    const cwd = join(scaffold.workspaceCwd, 'workspace')
    await writeFile(join(cwd, 'demo.html'), '<h1>Saved page</h1>')
    await writeFile(join(cwd, 'sample.wav'), wave)
    const video = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 48
      const stream = canvas.captureStream(10)
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
      const bytes = new Promise<Blob>((resolve) => { recorder.ondataavailable = (e) => { resolve(e.data) } })
      recorder.start()
      canvas.getContext('2d')?.fillRect(0, 0, 48, 48)
      await new Promise(resolve => setTimeout(resolve, 250))
      recorder.stop()
      for (const track of stream.getTracks()) track.stop()
      return Array.from(new Uint8Array(await (await bytes).arrayBuffer()))
    })
    await writeFile(join(cwd, 'sample.webm'), Buffer.from(video))
    const input = page.locator('[data-composer-input]').first()
    const settled = scaffold.whenTurnSettled()
    await input.fill('给我设计预览和图表。')
    await input.press('Enter')
    await settled
    const pick = (name: string) => page.locator('[data-chat-visual="' + name + '"]')
    await pick('svg').waitFor({ timeout: 8000 })
    expect(await page.locator('[data-chat-visual]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-chat-visual'))))
      .toMatchInlineSnapshot(`
        [
          "html",
          "mermaid",
          "chart",
          "svg",
          "html",
          "chart",
          "chart",
        ]
      `)
    expect(players).toBe(0)
    expect(loads).toBe(0)
    expect(diagrams).toBe(0)
    expect(await page.locator('video,audio').count()).toBe(0)
    const cards = page.locator('[data-chat-resource="link"]')
    await expect.poll(() => cards.count()).toBe(14)
    const post = cards.last()
    expect(await post.getAttribute('data-kind')).toBe('post')
    expect(await post.innerText()).not.toContain('https://')
    expect(await post.locator('a').first().getAttribute('href')).toBe('https://x.com/example/status/12345')
    expect(await cards.first().evaluate(el => el.closest('[data-layout]')?.getAttribute('data-layout'))).toBe('compact')
    await cards.first().scrollIntoViewIfNeeded()
    await cards.first().getByText('Garden preview').waitFor({ timeout: 5000 })
    expect(requests.filter(key => key.startsWith('yt:'))).toHaveLength(1)
    expect(players).toBe(0)
    await cards.first().getByRole('button', { name: '播放' }).click()
    await cards.first().frameLocator('iframe').getByText('Player').waitFor()
    expect(players).toBe(1)
    await cards.first().getByRole('button', { name: '关闭' }).click()
    expect(await cards.first().locator('iframe').count()).toBe(0)
    expect(await cards.first().getByText('Garden preview').count()).toBe(1)
    expect(await cards.first().evaluate(el => el.clientHeight)).toBeLessThan(150)
    await cards.first().screenshot({ path: '.artifacts/v346-compact.png' })
    await cards.nth(1).scrollIntoViewIfNeeded()
    await cards.nth(1).getByText('Garden preview').waitFor()
    const pin = cards.nth(2)
    await pin.getByText('Petronas Twin Towers KLCC').waitFor()
    await pin.getByText(/50088/u).waitFor()
    await pin.getByText(/3\.1579/u).waitFor()
    await pin.scrollIntoViewIfNeeded()
    await pin.locator('iframe').waitFor()
    expect(await pin.evaluate(el => el.clientHeight)).toBeLessThan(170)
    expect(await pin.locator('iframe').getAttribute('src')).toContain('q=Petronas%20Twin%20Towers%20KLCC')
    if (liveMap) {
      await pin.frameLocator('iframe').locator('body').waitFor({ timeout: 15000 })
      await pin.scrollIntoViewIfNeeded()
      await pin.frameLocator('iframe').locator('canvas, img').first().waitFor({ state: 'attached', timeout: 15000 })
      await page.waitForTimeout(1800)
      await pin.screenshot({ path: '.artifacts/v346-live-map.png' })
    } else {
      await pin.frameLocator('iframe').getByText('KLCC').waitFor()
    }
    await pin.getByRole('button', { name: '地图' }).click()
    await expect.poll(() => pin.evaluate(el => el.clientHeight)).toBeGreaterThan(210)
    await pin.getByRole('button', { name: '关闭' }).click()
    const rail = page.locator('[data-layout="rail"]')
    expect(await rail.locator('[data-kind="video"]').count()).toBe(10)
    expect(await rail.innerText()).not.toContain('https://')
    await rail.getByRole('button', { name: '下一张' }).click()
    await expect.poll(() => rail.locator('[tabindex="0"]').first().evaluate(el => el.scrollLeft)).toBeGreaterThan(10)
    await rail.getByRole('button', { name: '上一张' }).click()
    await expect.poll(() => rail.locator('[tabindex="0"]').first().evaluate(el => el.scrollLeft)).toBe(0)
    await rail.evaluate((el) => { el.scrollIntoView({ block: 'center' }) })
    await rail.screenshot({ path: '.artifacts/v346-rail.png' })
    await pin.screenshot({ path: '.artifacts/v346-map.png' })
    expect(requests.filter(key => key.includes('bilibili.com')).length).toBeLessThan(7)
    await post.scrollIntoViewIfNeeded()
    await expect.poll(() => post.getAttribute('data-plain')).toBe('true')
    expect(await post.innerText()).toBe('花园更新')
    const card = rail.locator('[data-kind="video"]').nth(7)
    await card.scrollIntoViewIfNeeded()
    await card.getByText('3:33', { exact: true }).waitFor()
    await card.evaluate((el) => { el.scrollIntoView({ inline: 'center', block: 'center' }) })
    if (live?.cover) {
      await expect.poll(() => card.locator('img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      await card.screenshot({ path: '.artifacts/v346-live.png' })
    }
    await rail.screenshot({ path: '.artifacts/v346-loaded-rail.png' })
    await card.locator('a').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: '复制链接地址', exact: true }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://www.bilibili.com/video/BV1GJ411x7h7')
    expect(requests.some(key => key.includes('reference') || key.includes('ABcD123_4-5'))).toBe(false)
    await page.locator('[data-chat-resource="media"]').first().getByRole('button', { name: '播放' }).click()
    await expect.poll(() => page.locator('audio').evaluate(el => (el as HTMLAudioElement).duration)).toBe(1)
    await page.locator('[data-chat-resource="media"]').last().getByRole('button', { name: '播放' }).click()
    await expect.poll(() => page.locator('video').evaluate(el => (el as HTMLVideoElement).videoWidth)).toBe(48)
    await page.screenshot({ path: '.artifacts/v346-audio.png' })
    const file = page.locator('[data-chat-resource="html"]')
    await file.getByRole('button', { name: '预览' }).click()
    await file.frameLocator('iframe').getByText('Saved page').waitFor({ timeout: 5000 })
    const sales = pick('chart').last()
    await sales.scrollIntoViewIfNeeded()
    await sales.locator('svg').waitFor()
    expect(await sales.locator('rect').count()).toBe(4)
    await sales.screenshot({ path: '.artifacts/v346-sales.png' })
    const chart = pick('chart').first()
    await chart.scrollIntoViewIfNeeded()
    await chart.locator('svg').waitFor({ timeout: 4000 })
    expect(await chart.locator('rect').count()).toBe(8)
    await chart.getByRole('button', { name: '用户' }).click()
    expect(await chart.locator('rect').count()).toBe(4)
    await chart.screenshot({ path: '.artifacts/v346-chart.png' })
    const html = pick('html').first()
    await html.scrollIntoViewIfNeeded()
    await html.frameLocator('iframe').getByText('夜光花园').waitFor({ timeout: 5000 })
    expect(await html.locator('iframe').getAttribute('sandbox')).toBe('')
    await html.screenshot({ path: '.artifacts/v346-html.png' })
    await html.getByRole('button', { name: '运行交互' }).click()
    const frame = html.frameLocator('iframe')
    await frame.getByRole('button', { name: '角色数值' }).click()
    await frame.getByRole('button', { name: '42' }).waitFor()
    expect(await html.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts')
    await html.getByRole('button', { name: '源码' }).click()
    expect(await html.locator('iframe').count()).toBe(0)
    const diagram = pick('mermaid')
    await diagram.scrollIntoViewIfNeeded()
    await diagram.locator('img').waitFor({ timeout: 15000 })
    await expect.poll(() => diagram.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const fits = () => diagram.locator('[data-graphic]').evaluate(el =>
      el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)
    await expect.poll(fits).toBe(true)
    await diagram.getByRole('button', { name: '放大' }).click()
    expect(await fits()).toBe(false)
    await diagram.getByRole('button', { name: '还原' }).click()
    await expect.poll(fits).toBe(true)
    await diagram.evaluate((el) => { el.scrollIntoView({ block: 'center' }) })
    expect(await diagram.evaluate((el) => {
      const inside = el.querySelector('[data-graphic]')?.getBoundingClientRect()
      return inside && Math.abs(inside.width - el.clientWidth) <= 2
    })).toBe(true)
    await diagram.screenshot({ path: '.artifacts/v346-diagram.png' })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 410, height: 830 })
    await diagram.scrollIntoViewIfNeeded()
    await expect.poll(fits).toBe(true)
    await rail.scrollIntoViewIfNeeded()
    await card.evaluate((el) => { el.scrollIntoView({ block: 'center', inline: 'center' }) })
    await page.waitForTimeout(400)
    expect(await rail.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    expect(await card.evaluate(el => el.clientWidth < (el.parentElement?.clientWidth ?? 0))).toBe(true)
    await rail.screenshot({ path: '.artifacts/v346-mobile-rail.png' })
    await chart.scrollIntoViewIfNeeded()
    await chart.getByRole('button', { name: '放大' }).click()
    expect(await chart.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.waitForTimeout(500)
    await page.screenshot({ path: '.artifacts/v346-narrow.png' })
    await page.setViewportSize({ width: 1300, height: 900 })
    const previous = loads
    await page.reload()
    await pick('svg').waitFor({ timeout: 15000 })
    const scroll = page.locator('[data-conversation-scroll]').filter({ has: pick('svg') }).last()
    const metrics = await scroll.evaluate(async (el) => {
      const height = el.scrollHeight
      const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))
      let time = await frame()
      const gaps: number[] = []
      for (let i = 0; i < 90; i++) {
        el.scrollTop = (height - el.clientHeight) * Math.abs(1 - i / 45)
        const next = await frame()
        gaps.push(Math.round(next - time))
        time = next
      }
      gaps.sort((a, b) => a - b)
      return { height, p50: gaps[45], p95: gaps[85], max: gaps.at(-1) }
    })
    console.log('Restored conversation frame intervals in ms', metrics)
    expect(metrics.height).toBeGreaterThan(4000)
    expect(loads).toBe(previous)
    expect(requests.some(key => key.includes('reference') || key.includes('ABcD123_4-5'))).toBe(false)
    expect(await page.locator('audio,video').count()).toBe(0)
    await rail.scrollIntoViewIfNeeded()
    expect(await rail.getByText('加载封面').count()).toBe(0)
    await rail.locator('[data-kind="video"]').first().getByText('3:33').waitFor()
    console.log('Visible card preview calls', requests.length)
    expect(requests.filter(key => key.includes('bilibili.com')).length).toBeLessThan(10)
    expect(players).toBe(1)
    await page.locator('[data-chat-resource="media"]').last().getByRole('button', { name: '演示视频' }).click()
    await expect.poll(() => page.locator('video').evaluate(el => (el as HTMLVideoElement).videoWidth)).toBe(48)
    await openSettings(page, 'zh')
    const dialog = page.getByRole('dialog', { name: '设置', exact: true })
    const preference = dialog.getByText('网页链接封面', { exact: true }).locator('../..')
    await preference.getByRole('button', { name: '进入视野时加载' }).click()
    await page.getByRole('menu').getByText('关闭', { exact: true }).click()
    await preference.getByRole('button', { name: '关闭' }).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await expect.poll(() => cards.count()).toBe(0)
    expect(leaks).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  } catch (error) {
    await page.screenshot({ path: '.artifacts/v346-error.png' })
    console.log(tripwire.pageErrors)
    throw error
  }
})

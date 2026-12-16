import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { chromium } from 'playwright'
import { APP_ICON_VARIANTS, ICON_OUTPUT_DIRECTORY } from '../scripts/render-app-icons.ts'

const DIST_ROOT = fileURLToPath(new URL('../dist', import.meta.url))

it('ships install metadata with the built web application', async () => {
  const index = await readFile(join(DIST_ROOT, 'index.html'), 'utf8')
  expect(index).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />')
  expect(index).toContain('<link rel="manifest" href="./manifest.webmanifest" />')
  expect(index).toContain('<link rel="apple-touch-icon" href="./apple-touch-icon.png" />')
  expect(index).toContain('<meta name="mobile-web-app-capable" content="yes" />')
  expect(index).toContain('<meta name="apple-mobile-web-app-title" content="deepshit" />')
  // ThemePresenter owns the live theme color; the manifest covers browser chrome before it runs.
  expect(index).not.toContain('<meta name="theme-color"')

  const manifest: unknown = JSON.parse(await readFile(join(DIST_ROOT, 'manifest.webmanifest'), 'utf8'))
  // Without an explicit id, each mount uses its resolved start_url as its identity.
  expect(manifest).toEqual({
    name: 'deepshit Harness',
    short_name: 'deepshit',
    description: 'An unofficial fork of DeepSeek Harness.',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  })
})

it('ships the checked-in artwork at each advertised size', async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    for (const { file, size } of APP_ICON_VARIANTS) {
      const shipped = await readFile(join(DIST_ROOT, file))
      expect(shipped.equals(await readFile(join(ICON_OUTPUT_DIRECTORY, file))), file).toBe(true)
      const dimensions = await page.evaluate(async (source) => {
        const image = new Image()
        image.src = source
        await image.decode()
        return [image.naturalWidth, image.naturalHeight]
      }, `data:image/png;base64,${shipped.toString('base64')}`)
      expect(dimensions, file).toEqual([size, size])
    }
  } finally { await browser.close() }
})

it('ships fixed-color favicons selected by document media queries', async () => {
  const index = await readFile(join(DIST_ROOT, 'index.html'), 'utf8')
  expect(index).toContain('<link rel="icon" type="image/svg+xml" href="./favicon-dark.svg" media="(prefers-color-scheme: dark)" />')
  expect(index).toContain('<link rel="icon" type="image/svg+xml" href="./favicon.svg" media="(prefers-color-scheme: light)" />')
  const light = await readFile(join(DIST_ROOT, 'favicon.svg'), 'utf8')
  const dark = await readFile(join(DIST_ROOT, 'favicon-dark.svg'), 'utf8')
  expect(light).not.toContain('<style>')
  expect(light).toContain('fill="#4176E6"')
  expect(dark).toContain('fill="#FFFFFF"')
  expect(dark.replaceAll('"#FFFFFF"', '"#4176E6"')).toBe(light)
})

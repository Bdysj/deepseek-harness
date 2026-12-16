/** Web install icon rendering and committed PNGs. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  APP_ICON_VARIANTS, ARTWORK_SOURCE, ICON_OUTPUT_DIRECTORY, MASKABLE_SAFE_RADIUS_RATIO, renderAppIcons,
  type AppIconVariant,
} from '../scripts/render-app-icons.ts'
import { pngSize } from './png-size.ts'

async function readPixels(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixel = (x: number, y: number) => data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)
  return { data, pixel }
}

async function expectIcon(variant: AppIconVariant, png: Buffer) {
  const { size, file, kind } = variant
  expect(pngSize(png), file).toEqual([size, size])
  const { data, pixel } = await readPixels(png)
  const corner = kind === 'rounded' ? 0 : 255
  expect([pixel(0, 0)[3], pixel(size - 1, 0)[3], pixel(0, size - 1)[3], pixel(size - 1, size - 1)[3]], file)
    .toEqual([corner, corner, corner, corner])
  const mid = size / 2
  expect([pixel(mid, 0)[3], pixel(size - 1, mid)[3], pixel(mid, size - 1)[3], pixel(0, mid)[3]], file)
    .toEqual([255, 255, 255, 255])

  const sky = pixel(0, 0)
  const center = (size - 1) / 2
  let translucent = 0
  let outside = 0
  let outline = 0
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4
      if (data[at + 3] !== 255) translucent += 1
      if (data[at + 3] === 255 && data[at]! + data[at + 1]! + data[at + 2]! < 384) outline += 1
      if (kind !== 'maskable' || Math.hypot(x - center, y - center) <= MASKABLE_SAFE_RADIUS_RATIO * size) continue
      // The platform may crop anything outside this circle. Check all paint,
      // including the pale shadow, not just the mascot's dark outline.
      if (data[at] !== sky[0] || data[at + 1] !== sky[1] || data[at + 2] !== sky[2]) outside += 1
    }
  }
  expect(outline / (size * size), file).toBeGreaterThan(kind === 'maskable' ? 0.08 : 0.13)
  if (kind === 'rounded') {
    const step = Math.round(size * 0.05)
    const inset = Math.round(size * 0.1)
    expect(pixel(step, step)[3], file).toBeLessThan(5)
    expect(pixel(inset, inset)[3], file).toBe(255)
  } else {
    expect(translucent, file).toBe(0)
  }
  if (kind === 'maskable') expect(outside, file).toBe(0)
}

describe('web install icons', () => {
  it('commits complete artwork with the intended corner treatment and maskable safe zone', async () => {
    for (const variant of APP_ICON_VARIANTS) {
      await expectIcon(variant, await readFile(join(ICON_OUTPUT_DIRECTORY, variant.file)))
    }
  })

  it('regenerates icons from the Web mark without a desktop asset', async () => {
    for (const { variant, png } of await renderAppIcons(await readFile(ARTWORK_SOURCE))) {
      await expectIcon(variant, png)
    }
  })

  it('rejects a foreground SVG with a non-square viewport', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 40"/>'
    await expect(renderAppIcons(Buffer.from(svg))).rejects.toThrow(/expected a square foreground SVG/)
  })

  it('rejects non-PNG bytes and incomplete image headers', () => {
    expect(() => pngSize(Buffer.from('<svg/>'))).toThrow(/PNG IHDR/)
    expect(() => pngSize(Buffer.alloc(33))).toThrow(/PNG IHDR/)
  })
})

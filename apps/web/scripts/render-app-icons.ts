/**
 * Rasterize the Web-owned fork mark into the committed install icons in `public/`.
 * Rerun `pnpm --filter @deepseek-ai/dsh-web-frontend run render:app-icons` after changing the artwork.
 * @module render-app-icons
 */

import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { assertNever } from '@deepseek-ai/dsh-util-values'

/** Transparent fork mark used as the foreground of each install icon. */
export const ARTWORK_SOURCE = fileURLToPath(new URL('./assets/install-mark.svg', import.meta.url))

/** Directory the generated PNGs are committed to. */
export const ICON_OUTPUT_DIRECTORY = fileURLToPath(new URL('../public/', import.meta.url))

/** Radius a platform mask is guaranteed to show, as a fraction of the icon edge. */
export const MASKABLE_SAFE_RADIUS_RATIO = 0.4

const TILE_EDGE = 512
const TILE_CENTER = TILE_EDGE / 2
const TILE_CORNER_RADIUS = 112
const TILE_COLOR = '#F2F6FF'
const GRID_COLOR = '#E1EBFC'
const MASKABLE_ARTWORK_SCALE = 0.78
const RENDER_SCALE = 4
const SOURCE_DENSITY = 72

/** One committed install icon: the manifest or link member it serves and its edge in pixels. */
export interface AppIconVariant {
  /** File name inside `public/`. */
  readonly file: string
  /** Square edge in pixels. */
  readonly size: number
  /** Target rendering; `tile` is an opaque square for system masking. */
  readonly kind: 'rounded' | 'tile' | 'maskable'
}

/** Follow the manifest order, with the separate Apple touch icon last. */
export const APP_ICON_VARIANTS: readonly AppIconVariant[] = [
  { file: 'icon-192.png', size: 192, kind: 'rounded' },
  { file: 'icon-512.png', size: 512, kind: 'rounded' },
  { file: 'icon-maskable-512.png', size: 512, kind: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, kind: 'tile' },
]

function grid(): string {
  const positions = [140, 256, 372]
  const lines = positions.map(at => `M${at} 0v${TILE_EDGE} M0 ${at}h${TILE_EDGE}`).join(' ')
  return `<path d="${lines}" stroke="${GRID_COLOR}" stroke-width="3"/>`
}

function tile(source: Buffer, kind: AppIconVariant['kind']): string {
  const uri = `data:image/svg+xml;base64,${source.toString('base64')}`
  const extent = `width="${TILE_EDGE}" height="${TILE_EDGE}"`
  const background = `<rect ${extent} fill="${TILE_COLOR}"/>`
  // Centre the visible ink, not the blank margins of the supplied vector.
  const mark = `<image x="18" y="32" width="448" height="448" href="${uri}"/>`
  const gridded = `${background}${grid()}${mark}`
  const root = `<svg xmlns="http://www.w3.org/2000/svg" ${extent} viewBox="0 0 ${TILE_EDGE} ${TILE_EDGE}">`
  switch (kind) {
    case 'rounded':
      return `${root}<defs><clipPath id="tile"><rect ${extent} rx="${TILE_CORNER_RADIUS}"/></clipPath></defs>`
        + `<g clip-path="url(#tile)">${gridded}</g></svg>`
    case 'tile':
      return `${root}${gridded}</svg>`
    case 'maskable':
      return `${root}${background}<g transform="translate(${TILE_CENTER} ${TILE_CENTER}) scale(${MASKABLE_ARTWORK_SCALE})`
        + ` translate(${-TILE_CENTER} ${-TILE_CENTER})">${mark}</g></svg>`
    default:
      return assertNever(kind)
  }
}

async function renderPng(document: string, size: number): Promise<Buffer> {
  const renderSize = Math.max(TILE_EDGE, size * RENDER_SCALE)
  const raster = await sharp(Buffer.from(document), { density: SOURCE_DENSITY * renderSize / TILE_EDGE }).png().toBuffer()
  return sharp(raster).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer()
}

/**
 * Render the rounded, maskable and Apple touch icons from the transparent fork mark.
 * @param source - complete square SVG document for the foreground artwork.
 * @returns one PNG per {@link APP_ICON_VARIANTS} entry, in declaration order.
 */
export async function renderAppIcons(source: Buffer): Promise<readonly { variant: AppIconVariant; png: Buffer }[]> {
  // The SVG decoder may ignore a broken embedded image, leaving a blank tile.
  const { format, width, height } = await sharp(source).metadata()
  if (format !== 'svg' || width !== height) throw new Error('app icons: expected a square foreground SVG')
  return Promise.all(APP_ICON_VARIANTS.map(async variant => ({
    variant,
    png: await renderPng(tile(source, variant.kind), variant.size),
  })))
}

async function main(): Promise<void> {
  const icons = await renderAppIcons(await readFile(ARTWORK_SOURCE))
  await Promise.all(icons.map(async ({ variant, png }) => {
    await writeFile(resolve(ICON_OUTPUT_DIRECTORY, variant.file), png)
  }))
  console.info(`app icons: wrote ${icons.map(icon => icon.variant.file).join(', ')} to ${ICON_OUTPUT_DIRECTORY}`)
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) await main()

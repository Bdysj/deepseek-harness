// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { RunningWhaleTail } from '../src/client/chat/RunningWhaleTail.tsx'

afterEach(cleanup)

describe('RunningWhaleTail', () => {
  it('renders the decorative two-phase poop-queue GIF stage and reduced-motion still without inline styles', () => {
    const view = render(<RunningWhaleTail />)
    const stage = view.container.firstElementChild!
    expect(stage.tagName).toBe('SPAN')
    expect(stage.getAttribute('aria-hidden')).toBe('true')
    expect(stage.hasAttribute('data-deepshit-poop-queue')).toBe(true)
    const images = [...stage.querySelectorAll('img')]
    expect(images).toHaveLength(3)
    expect(images[0]?.getAttribute('src')).toContain('deepshit-thinking-intro.gif')
    expect(images[1]?.getAttribute('src')).toContain('deepshit-thinking-queue.gif')
    expect(images[2]?.getAttribute('src')).toContain('deepshit-thinking-still.png')
    for (const img of images) expect(img.alt).toBe('')
    expect(view.container.querySelector('[style]')).toBeNull()
  })

  it('ships transparent GIF assets for both the 0->4 intro buildup and infinite FIFO loop', () => {
    const intro = readFileSync(resolve(import.meta.dirname, '../src/client/assets/deepshit-thinking-intro.gif'))
    const loop = readFileSync(resolve(import.meta.dirname, '../src/client/assets/deepshit-thinking-queue.gif'))
    const still = readFileSync(resolve(import.meta.dirname, '../src/client/assets/deepshit-thinking-still.png'))
    expect(intro.subarray(0, 6).toString('ascii')).toMatch(/^GIF8[79]a$/)
    expect(loop.subarray(0, 6).toString('ascii')).toMatch(/^GIF8[79]a$/)
    expect(loop.includes(Buffer.from('NETSCAPE2.0'))).toBe(true)
    expect([intro.readUInt16LE(6), intro.readUInt16LE(8)]).toEqual([540, 176])
    expect([loop.readUInt16LE(6), loop.readUInt16LE(8)]).toEqual([540, 176])
    expect([...still.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
})

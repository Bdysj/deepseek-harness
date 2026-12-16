// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { en } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { apply, inject } from '../src/client/index.ts'
import { OfficialBrandMark, OfficialBrandName, POOP_CYCLE_DURATION_MS } from '../src/client/Brand.tsx'
import { apply as hostApply } from '../src/index.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const HOLES = [
  'sidebar.brand.mark',
  'sidebar.brand.name',
  'conversation.hero.brand.mark',
  'conversation.hero.frame',
] as const

async function bench(declare = true) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  // The plugin injects `theme` because the whale reads the `useTheme` standard prop that service's owner publishes.
  ctx.provide('theme', {} as never)
  const slots = ctx.get('slots') as SlotRegistry
  const declareHoles = () => slots.register({
    name: 'root',
    children: Object.fromEntries(HOLES.map(name => [name, {
      kind: name === 'conversation.hero.frame' ? 'hoc' : 'single',
      scope: 'root',
    }])),
  } as never, () => null)
  const disposeHoles = declare ? declareHoles() : undefined
  return { ctx, slots, declareHoles, disposeHoles }
}

describe('bundled browser-brand plugin', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the slot registry and the theme owner of the useTheme prop', () => {
    expect(inject).toEqual(['slots', 'theme'])
  })

  it('fills both local-build marks while leaving the sidebar name and version to the fallback', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'local')
    const subject = await bench()
    const fiber = subject.ctx.plugin({ inject: [...inject], apply })
    try {
      await fiber.await()
      expect(subject.slots.entries('sidebar.brand.mark')).toHaveLength(1)
      expect(subject.slots.entries('sidebar.brand.name')).toHaveLength(0)
      expect(subject.slots.entries('conversation.hero.brand.mark')).toHaveLength(1)
      expect(subject.slots.entries('conversation.hero.frame')).toHaveLength(1)
    } finally {
      await fiber.dispose()
    }
  })

  it('fills declarations before or after apply and removes every occupant on teardown', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const before = await bench()
    const fiber = before.ctx.plugin({ inject: [...inject], apply })
    try {
      await fiber.await()
      for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(1)

      before.disposeHoles?.()
      for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(0)
      before.declareHoles()
      await Promise.resolve()
      for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(1)
    } finally {
      await fiber.dispose()
    }
    for (const hole of HOLES) expect(before.slots.entries(hole)).toHaveLength(0)

    const after = await bench(false)
    const earlyFiber = after.ctx.plugin({ inject: [...inject], apply })
    try {
      await earlyFiber.await()
      for (const hole of HOLES) expect(after.slots.entries(hole)).toHaveLength(0)
      after.declareHoles()
      await Promise.resolve()
      for (const hole of HOLES) expect(after.slots.entries(hole)).toHaveLength(1)
    } finally {
      await earlyFiber.dispose()
    }
  })

  it('registers the whale as a self-contained frame layer without replacing the hero mark', async () => {
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const subject = await bench()
    const fiber = subject.ctx.plugin({ inject: [...inject], apply })
    try {
      await fiber.await()
      const [entry] = subject.slots.entries('conversation.hero.frame')
      expect(entry?.options.id).toBe('pixel-whale')
      expect(entry?.inject).toBeUndefined()
      expect(subject.slots.entries('conversation.hero.brand.mark')).toHaveLength(1)
    } finally {
      await fiber.dispose()
    }
  })

  it('renders the exact name as text', () => {
    render(<OfficialBrandName t={makeTranslate(en)} />)
    expect(screen.getByText('Deepshit Harness')).toBeTruthy()
  })

  it.each([24, 34, 52])('renders the resting pooping mascot at %dpx and plays the full GIF once per click burst', (size) => {
    vi.useFakeTimers()
    const { container } = render(<OfficialBrandMark size={size} />)
    const trigger = container.querySelector<HTMLElement>('[data-brand-animation]')
    const image = container.querySelector('img')
    expect(trigger).not.toBeNull()
    expect(image?.getAttribute('src')).toContain('deepshit-pooping-idle.svg')
    expect(image?.width).toBe(size)
    expect(image?.height).toBe(size)
    expect(image?.alt).toBe('')

    // Clicking plays the full transparent pooping GIF once.
    fireEvent.click(trigger!)
    expect(trigger?.getAttribute('data-playing')).toBe('true')
    expect(container.querySelector('img')?.getAttribute('src')).toContain('deepshit-poop-cycle.gif')

    // Repeated clicks while playing are ignored and do not extend or restart playback.
    act(() => { vi.advanceTimersByTime(1500) })
    fireEvent.click(trigger!)
    fireEvent.click(trigger!)
    expect(trigger?.getAttribute('data-playing')).toBe('true')

    act(() => { vi.advanceTimersByTime(POOP_CYCLE_DURATION_MS - 1500) })
    expect(trigger?.getAttribute('data-playing')).toBeNull()
    expect(container.querySelector('img')?.getAttribute('src')).toContain('deepshit-pooping-idle.svg')
  })
})

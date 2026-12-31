// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest'
import { watchTurnWave } from '../src/client/chat/turn-wave.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps navigation static without a Desktop playback meter', () => {
  const rail = document.createElement('div')
  const dispose = watchTurnWave(rail)
  dispose()
  expect(rail.childElementCount).toBe(0)
})

it('animates mounted marks only while visible and clears levels when playback or motion stops', () => {
  vi.useFakeTimers()
  const motion = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', () => motion)
  const disconnect = vi.fn()
  let intersect!: (visible: boolean) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = (visible) => { notify([{ isIntersecting: visible }]) }
    }
    observe() {}
    disconnect = disconnect
  })
  const stop = vi.fn()
  let emit!: (peak: number) => void
  const subscribe = vi.fn((listener: typeof emit) => {
    emit = listener
    return stop
  })
  vi.stubGlobal('dshDesktop', { onOutputLevel: subscribe })
  const rail = document.createElement('div')
  const button = document.createElement('button')
  button.dataset.index = '9'
  rail.appendChild(button)
  const level = () => button.style.getPropertyValue('--turn-wave')
  const dispose = watchTurnWave(rail)
  try {
    expect(subscribe).not.toHaveBeenCalled()
    intersect(true)
    emit(32)
    expect(Number(level())).toBe(1)
    rail.dispatchEvent(new Event('pointerenter'))
    emit(0)
    vi.advanceTimersByTime(1300)
    expect(Number(level())).toBe(1)
    rail.dispatchEvent(new Event('pointerleave'))
    vi.advanceTimersByTime(1300)
    expect(level()).toBe('')
    expect(vi.getTimerCount()).toBe(0)
    emit(24)
    intersect(false)
    expect(level()).toBe('')
    expect(stop).toHaveBeenCalledTimes(1)
    intersect(true)
    motion.matches = true
    motion.dispatchEvent(new Event('change'))
    expect(stop).toHaveBeenCalledTimes(2)
    motion.matches = false
    motion.dispatchEvent(new Event('change'))
    emit(16)
    expect(Number(level())).toBe(.5)
  } finally { dispose() }
  expect(disconnect).toHaveBeenCalledOnce()
  expect(stop).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(0)
  expect(level()).toBe('')
})

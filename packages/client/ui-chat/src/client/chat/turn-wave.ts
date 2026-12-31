/** Drive visible navigation ticks without publishing audio events to React or the conversation. */
interface OutputMeter {
  onOutputLevel?: (listener: (peak: number) => void) => () => void
}

/** Connect only when the rail is on screen and motion is allowed.
 * @param scroller - Virtualized rail viewport.
 * @returns Cleanup for visibility observers and the shared Desktop meter.
 */
export function watchTurnWave(scroller: HTMLElement): () => void {
  const desktop = (globalThis as typeof globalThis & { dshDesktop?: OutputMeter }).dshDesktop
  const subscribe = desktop?.onOutputLevel
  if (!subscribe || typeof IntersectionObserver === 'undefined') return () => {}
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const samples = new Float32Array(24)
  let subscribed: (() => void) | undefined
  let visible = false
  let hovering = false
  let level = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const marks = () => scroller.querySelectorAll<HTMLButtonElement>('button[data-index]')
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    samples.fill(0)
    level = 0
    for (const mark of marks()) mark.style.removeProperty('--turn-wave')
  }
  const paint = () => {
    timer = undefined
    if (hovering) return
    samples.copyWithin(1, 0, samples.length - 1)
    samples[0] = level
    if (!samples.some(value => value > 0)) { clear(); return }
    const buttons = marks()
    const middle = (buttons.length - 1) / 2
    buttons.forEach((button, i) => {
      const distance = Math.abs(middle - i)
      const sample = samples[Math.floor(distance)] ?? 0
      const envelope = 1 - distance / (middle + 2) * .64
      button.style.setProperty('--turn-wave', (sample * envelope).toFixed(3))
    })
    if (level === 0 || samples.some(value => value !== level)) timer = setTimeout(paint, 50)
  }
  const update = () => {
    if (visible && !document.hidden && !motion.matches) {
      subscribed ??= subscribe((peak) => {
        level = peak / 32
        if (timer === undefined) paint()
      })
    } else if (subscribed) {
      subscribed()
      subscribed = undefined
      clear()
    }
  }
  const enter = () => { hovering = true }
  const leave = () => {
    hovering = false
    if (subscribed && timer === undefined) paint()
  }
  scroller.addEventListener('pointerenter', enter)
  scroller.addEventListener('pointerleave', leave)
  const observer = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting === true
    update()
  })
  observer.observe(scroller)
  motion.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)
  return () => {
    observer.disconnect()
    scroller.removeEventListener('pointerenter', enter)
    scroller.removeEventListener('pointerleave', leave)
    motion.removeEventListener('change', update)
    document.removeEventListener('visibilitychange', update)
    subscribed?.()
    clear()
  }
}

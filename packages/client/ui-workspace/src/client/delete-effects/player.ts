/**
 * Full-window Session deletion effects. A run covers the whole page, blocks pointer and keyboard input until it ends,
 * draws one of three canvas animations, optionally plays its recorded sound, and tells the caller when the cover is
 * opaque enough to remove the Session underneath it.
 */

/** Deletion effects a user can choose, in settings order. */
export const SESSION_DELETE_EFFECTS = ['flush', 'blackhole', 'wash'] as const

/** One deletion effect: toilet flush, black hole, or screen wash. */
export type SessionDeleteEffect = typeof SESSION_DELETE_EFFECTS[number]

/** Effect used when no choice has been saved. */
export const DEFAULT_SESSION_DELETE_EFFECT: SessionDeleteEffect = 'flush'

/** What the animation writes on its cover: the Session title and what its deletion removes. */
export interface SessionDeleteEffectSubject {
  /** Session title shown in the animation. */
  readonly title: string
  /** Subagent and side-conversation Sessions removed with it. */
  readonly descendants: number
  /** Temporary files removed with it. */
  readonly scratchFiles: number
  /** Formatted total size of those files, such as `28.4 MB`; empty hides the size. */
  readonly scratchSize: string
}

/** Settings and text for one run. */
export interface SessionDeleteEffectOptions {
  /** Animation to draw. */
  readonly effect: SessionDeleteEffect
  /** Whether to play the effect's recorded sound. */
  readonly sound: boolean
  /** Title and counts drawn into the animation. */
  readonly subject: SessionDeleteEffectSubject
  /** Status line shown in the progress pill at the bottom of the cover. */
  readonly statusText: string
}

/** Handle of a running effect. */
export interface SessionDeleteEffectRun {
  /** Resolves once the cover hides the page; the caller removes the Session then. Never rejects. */
  readonly covered: Promise<void>
  /** Resolves when the animation has ended or was cancelled and the cover is gone. Never rejects. */
  readonly finished: Promise<void>
  /** Remove the cover now and stop the sound. Safe to call more than once. */
  cancel(): void
}

type SchemeKey = 'a' | 'b' | 'c'
type Renderer = (ctx: CanvasRenderingContext2D, progress: number, seconds: number, light: boolean) => void
type SchemeBuilder = (width: number, height: number, session: SchemeSession) => Renderer

/** Session fields the ported renderers read. */
interface SchemeSession {
  title: string
  tone: string
  poopCount: number
  descendants: number
  scratchFiles: number
  scratchSize: string
}

/** Length in seconds and cover point (fraction of the length) of each animation, from the effect design. */
const TIMING: Readonly<Record<SchemeKey, { readonly seconds: number; readonly coverAt: number }>> = {
  a: { seconds: 3.1, coverAt: 0.5 },
  b: { seconds: 6.4, coverAt: 0.58 },
  c: { seconds: 5.8, coverAt: 0.11 },
}

const SCHEME_KEY: Readonly<Record<SessionDeleteEffect, SchemeKey>> = { flush: 'a', blackhole: 'b', wash: 'c' }

/** Desktop bridge that hides or recolors the native window controls, which page content cannot draw over. */
interface EffectChromeBridge {
  cover(color: string): void
  release(): void
}

/** Milliseconds between samples of the cover color that the Windows caption buttons copy. */
const CHROME_SAMPLE_MS = 120

function effectChrome(): EffectChromeBridge | undefined {
  return (globalThis as typeof globalThis & { dshDesktop?: { effectChrome?: EffectChromeBridge } }).dshDesktop?.effectChrome
}

/** Above every application layer, including modals and toasts. */
const COVER_Z_INDEX = '2147483000'

let audioContext: AudioContext | undefined
const decodedSounds = new Map<SchemeKey, AudioBuffer>()

async function soundBuffer(key: SchemeKey): Promise<AudioBuffer> {
  audioContext ??= new AudioContext()
  if (audioContext.state === 'suspended') await audioContext.resume()
  const cached = decodedSounds.get(key)
  if (cached !== undefined) return cached
  const { DELETE_EFFECT_SOUNDS } = await import('./sounds.ts')
  const binary = atob(DELETE_EFFECT_SOUNDS[key])
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  const buffer = await audioContext.decodeAudioData(bytes.buffer)
  decodedSounds.set(key, buffer)
  return buffer
}

async function playSound(key: SchemeKey): Promise<AudioBufferSourceNode | undefined> {
  try {
    const buffer = await soundBuffer(key)
    const context = audioContext
    if (context === undefined) return undefined
    const source = context.createBufferSource()
    source.buffer = buffer
    const gain = context.createGain()
    gain.gain.value = 0.94
    source.connect(gain).connect(context.destination)
    source.start(0)
    return source
  } catch (soundFailed) {
    // The animation still runs when the page cannot decode or play audio.
    console.warn('Session deletion sound skipped', soundFailed)
    return undefined
  }
}

async function schemeBuilder(key: SchemeKey): Promise<SchemeBuilder> {
  const schemes: Record<string, SchemeBuilder> = await import('./schemes.ts')
  const builder = key === 'a' ? schemes['buildSchemeA'] : key === 'b' ? schemes['buildSchemeB'] : schemes['buildSchemeC']
  if (builder === undefined) throw new Error(`Session deletion effect ${key} is missing`)
  return builder
}

/** Whether the page currently paints a light background, so the renderers pick matching colors. */
function pageIsLight(): boolean {
  const color = getComputedStyle(document.body).backgroundColor
  const channels = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(color)
  if (channels === null) return !matchMedia('(prefers-color-scheme: dark)').matches
  const [red, green, blue] = [Number(channels[1]), Number(channels[2]), Number(channels[3])]
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 > 0.5
}

function createCover(statusText: string): { root: HTMLDivElement; canvas: HTMLCanvasElement; bar: HTMLSpanElement } {
  const root = document.createElement('div')
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'polite')
  Object.assign(root.style, {
    position: 'fixed', inset: '0', zIndex: COVER_Z_INDEX, cursor: 'wait', userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>)
  const canvas = document.createElement('canvas')
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' } satisfies Partial<CSSStyleDeclaration>)
  const pill = document.createElement('div')
  Object.assign(pill.style, {
    position: 'absolute', left: '50%', bottom: '16px', transform: 'translateX(-50%)', pointerEvents: 'none',
    display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 14px', borderRadius: '999px',
    background: 'rgba(0, 0, 0, 0.75)', border: '1px solid rgba(255, 255, 255, 0.15)', color: '#fff',
    font: '500 12px/18px system-ui, sans-serif', whiteSpace: 'nowrap', maxWidth: 'calc(100vw - 32px)',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.3)',
  } satisfies Partial<CSSStyleDeclaration>)
  const text = document.createElement('span')
  text.textContent = statusText
  Object.assign(text.style, { overflow: 'hidden', textOverflow: 'ellipsis' } satisfies Partial<CSSStyleDeclaration>)
  const track = document.createElement('span')
  Object.assign(track.style, {
    flex: 'none', width: '64px', height: '6px', borderRadius: '999px', overflow: 'hidden',
    background: 'rgba(255, 255, 255, 0.2)',
  } satisfies Partial<CSSStyleDeclaration>)
  const bar = document.createElement('span')
  Object.assign(bar.style, {
    display: 'block', width: '0%', height: '100%', borderRadius: '999px', background: '#60A5FA',
  } satisfies Partial<CSSStyleDeclaration>)
  track.append(bar)
  pill.append(text, track)
  root.append(canvas, pill)
  return { root, canvas, bar }
}

/**
 * Cover the page with a deletion effect.
 * @param options - effect, sound switch, drawn Session details, and the progress text.
 * @returns the run handle; `covered` is the moment to delete, `finished` the moment the page is visible again.
 */
export function playSessionDeleteEffect(options: SessionDeleteEffectOptions): SessionDeleteEffectRun {
  const key = SCHEME_KEY[options.effect]
  const timing = TIMING[key]
  let resolveCovered!: () => void
  let resolveFinished!: () => void
  const covered = new Promise<void>((resolve) => { resolveCovered = resolve })
  const finished = new Promise<void>((resolve) => { resolveFinished = resolve })
  const { root, canvas, bar } = createCover(options.statusText)
  const blockKeys = (event: KeyboardEvent): void => { event.preventDefault(); event.stopPropagation() }
  window.addEventListener('keydown', blockKeys, true)
  document.body.append(root)
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  previousFocus?.blur()
  let frame = 0
  let ended = false
  let source: AudioBufferSourceNode | undefined
  const chrome = effectChrome()
  let chromeColor = ''
  let chromeSampledAt = -Infinity

  const end = (): void => {
    if (ended) return
    ended = true
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown', blockKeys, true)
    root.remove()
    if (chromeColor !== '') chrome?.release()
    try {
      source?.stop()
    } catch (alreadyStopped) {
      // A clip that already ended throws on stop; nothing is left to silence.
      void alreadyStopped
    }
    resolveCovered()
    resolveFinished()
  }

  void schemeBuilder(key).then((build) => {
    if (ended) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(360, Math.round(window.innerWidth))
    const height = Math.max(360, Math.round(window.innerHeight))
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const context = canvas.getContext('2d')
    if (context === null) { end(); return }
    const session: SchemeSession = {
      title: options.subject.title, tone: 'brown', poopCount: 0,
      descendants: options.subject.descendants, scratchFiles: options.subject.scratchFiles,
      scratchSize: options.subject.scratchSize,
    }
    const render = build(width, height, session)
    const light = pageIsLight()
    if (options.sound) void playSound(key).then((started) => { if (ended) started?.stop(); else source = started })
    const start = performance.now()
    const tick = (now: number): void => {
      if (ended) return
      const seconds = (now - start) / 1000
      const progress = Math.min(1, Math.max(0, seconds / timing.seconds))
      bar.style.width = `${(progress * 100).toFixed(1)}%`
      if (progress >= timing.coverAt) resolveCovered()
      context.save()
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)
      render(context, progress, seconds, light)
      context.restore()
      if (chrome !== undefined && now - chromeSampledAt >= CHROME_SAMPLE_MS) {
        chromeSampledAt = now
        // The top-right pixel sits under the Windows caption buttons.
        const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(canvas.width - 1, 0, 1, 1).data
        const color = `rgb(${red}, ${green}, ${blue})`
        // A see-through corner shows the page, whose caption colors stay in place.
        if (alpha >= 128 && color !== chromeColor) {
          chromeColor = color
          chrome.cover(color)
        }
      }
      if (progress < 1) frame = requestAnimationFrame(tick)
      else end()
    }
    frame = requestAnimationFrame(tick)
  }, (loadFailed: unknown) => {
    // Deletion must not depend on the decoration: without the renderers the cover simply ends.
    console.warn('Session deletion effect skipped', loadFailed)
    end()
  })

  return { covered, finished, cancel: end }
}

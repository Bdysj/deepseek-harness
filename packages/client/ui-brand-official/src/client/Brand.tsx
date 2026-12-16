/** Decorative mark and sidebar name for the bundled fork. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import deepshitPoopingIdle from './assets/deepshit-pooping-idle.svg'
import deepshitPoopCycle from './assets/deepshit-poop-cycle.gif'
import css from './Brand.module.css'

/** Full duration (ms) of one single-shot cycle of `deepshit-poop-cycle.gif` (52 frames @ 20fps + settle margin). */
export const POOP_CYCLE_DURATION_MS = 2750

let cachedGifUrl: string | undefined
let cachedGifBlob: Blob | null = null
let cachedGifLoad: Promise<Blob | null> | null = null

function preloadPoopCycleGif(url: string): Promise<Blob | null> {
  if (cachedGifUrl === url && cachedGifBlob !== null) return Promise.resolve(cachedGifBlob)
  if (cachedGifUrl === url && cachedGifLoad !== null) return cachedGifLoad
  if (typeof fetch !== 'function') return Promise.resolve(null)
  cachedGifUrl = url
  cachedGifBlob = null
  cachedGifLoad = Promise.resolve()
    .then(() => fetch(url))
    .then(response => (response.ok ? response.blob() : null))
    .then((blob) => {
      if (cachedGifUrl === url) cachedGifBlob = blob
      return blob
    })
    .catch(() => null)
  return cachedGifLoad
}

/**
 * Render the mascot next to the identity or greeting text supplied by the host surface.
 * Shows the mid-poop icon at rest; clicking plays the full transparent pooping GIF once
 * (repeated clicks while playing are ignored so the animation plays strictly once).
 * @param props - Host-supplied mark presentation.
 * @returns an interactive mascot element at the requested size.
 */
export function OfficialBrandMark({ size }: Pick<PropsRuntime<'sidebar.brand.mark' | 'conversation.hero.brand.mark'>, 'size'>) {
  const [activeGifSrc, setActiveGifSrc] = useState<string | null>(null)
  const playingRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const objectUrlRef = useRef<string | null>(null)

  const clearPlayback = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (objectUrlRef.current !== null) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
    playingRef.current = false
  }, [])

  useEffect(() => {
    void preloadPoopCycleGif(deepshitPoopCycle)
    return () => {
      clearPlayback()
    }
  }, [clearPlayback])

  const handleClick = useCallback((event: ReactMouseEvent<HTMLSpanElement>): void => {
    // Collapsed sidebar rail places this mark inside the sidebar expand button; let the toggle handle it.
    if (event.currentTarget.closest('[data-sidebar-toggle]') !== null) return
    event.stopPropagation()
    if (playingRef.current) return
    playingRef.current = true

    let nextSrc = deepshitPoopCycle
    if (cachedGifUrl === deepshitPoopCycle && cachedGifBlob !== null && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(cachedGifBlob)
      objectUrlRef.current = objectUrl
      nextSrc = objectUrl
    } else {
      void preloadPoopCycleGif(deepshitPoopCycle)
    }

    setActiveGifSrc(nextSrc)
    timerRef.current = window.setTimeout(() => {
      clearPlayback()
      setActiveGifSrc(null)
    }, POOP_CYCLE_DURATION_MS)
  }, [clearPlayback])

  const playing = activeGifSrc !== null
  return (
    <span
      className={css.markTrigger}
      data-brand-animation=""
      data-playing={playing ? 'true' : undefined}
      onClick={handleClick}
    >
      <img
        className={css.markImage}
        src={activeGifSrc ?? deepshitPoopingIdle}
        width={size}
        height={size}
        alt=""
        draggable={false}
      />
    </span>
  )
}

/**
 * Render the sidebar name without the local build metadata.
 * @param props - Shared locale vocabulary.
 * @returns the product name as text.
 */
export function OfficialBrandName({ t }: PropsLocale<'common'>) {
  return <span className={css.name}>{t('brand.localBuild')}</span>
}

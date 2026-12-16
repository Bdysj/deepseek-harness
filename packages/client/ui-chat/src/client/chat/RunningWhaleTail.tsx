/** Animated flat-cartoon whale + 4-poop FIFO queue for the running Chat status. */
import { useEffect, useState } from 'react'
import thinkingIntroGif from '../assets/deepshit-thinking-intro.gif'
import thinkingQueueGif from '../assets/deepshit-thinking-queue.gif'
import thinkingStillPng from '../assets/deepshit-thinking-still.png'
import queueCss from './RunningWhaleTail.module.css'

const blobCache = new Map<string, Blob>()
const pendingLoads = new Map<string, Promise<Blob | null>>()

function preloadGifBlob(url: string): Promise<Blob | null> {
  const existing = blobCache.get(url)
  if (existing !== undefined) return Promise.resolve(existing)
  const pending = pendingLoads.get(url)
  if (pending !== undefined) return pending
  if (typeof fetch !== 'function') return Promise.resolve(null)
  const task = Promise.resolve()
    .then(() => fetch(url))
    .then(response => (response.ok ? response.blob() : null))
    .then((blob) => {
      if (blob !== null) blobCache.set(url, blob)
      pendingLoads.delete(url)
      return blob
    })
    .catch(() => {
      pendingLoads.delete(url)
      return null
    })
  pendingLoads.set(url, task)
  return task
}

function createFreshGifUrls(): { introSrc: string; loopSrc: string; revoke: () => void } {
  const introBlob = blobCache.get(thinkingIntroGif)
  const loopBlob = blobCache.get(thinkingQueueGif)
  if (introBlob !== undefined && loopBlob !== undefined && typeof URL.createObjectURL === 'function') {
    const introUrl = URL.createObjectURL(introBlob)
    const loopUrl = URL.createObjectURL(loopBlob)
    return {
      introSrc: introUrl,
      loopSrc: loopUrl,
      revoke: () => {
        URL.revokeObjectURL(introUrl)
        URL.revokeObjectURL(loopUrl)
      },
    }
  }
  return {
    introSrc: thinkingIntroGif,
    loopSrc: thinkingQueueGif,
    revoke: () => {},
  }
}

/**
 * Render the Deepshit whale continuously pooping into a 4-slot FIFO queue.
 * Phase 1 (`deepshit-thinking-intro.gif`, 4.0s) builds 1 -> 2 -> 3 -> 4 poops;
 * Phase 2 (`deepshit-thinking-queue.gif`, 1.0s infinite loop) seamlessly takes over
 * at 4.0s via CSS keyframes (zero JS timers), pushing the oldest poop rightward through
 * the smooth alpha-fade mask on every cycle until the model responds.
 * @returns the decorative animated queue with reduced-motion static fallback.
 */
export function RunningWhaleTail({ staticOnly = false }: { readonly staticOnly?: boolean } = {}) {
  const [urls] = useState(createFreshGifUrls)

  useEffect(() => {
    void preloadGifBlob(thinkingIntroGif)
    void preloadGifBlob(thinkingQueueGif)
    return () => {
      urls.revoke()
    }
  }, [urls])

  if (staticOnly) {
    return (
      <span className={queueCss.queueStage} data-deepshit-poop-queue aria-hidden="true">
        <img className={queueCss.queueLayer} src={thinkingStillPng} alt="" draggable={false} />
      </span>
    )
  }

  return (
    <span className={queueCss.queueStage} data-deepshit-poop-queue aria-hidden="true">
      <img
        className={`${queueCss.queueLayer} ${queueCss.queueIntro}`}
        src={urls.introSrc}
        alt=""
        draggable={false}
      />
      <img
        className={`${queueCss.queueLayer} ${queueCss.queueLoop}`}
        src={urls.loopSrc}
        alt=""
        draggable={false}
      />
      <img
        className={`${queueCss.queueLayer} ${queueCss.queueStill}`}
        src={thinkingStillPng}
        alt=""
        draggable={false}
      />
    </span>
  )
}

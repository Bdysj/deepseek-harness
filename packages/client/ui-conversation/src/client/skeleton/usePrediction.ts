/** Suggestions follow completed turns and deliberate reviews of idle chats. */
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { InputActions } from '../contract/input.ts'
import type { ComposerBarInjected } from '../contract/slots.ts'

/**
 * Keep predicted text outside the draft until the user accepts it.
 * @param sid - Current live session.
 * @param running - Conversation activity.
 * @param draft - Plain text before any completion.
 * @param api - Session-bound host operations.
 * @param actions - Revision-checked editor operations.
 * @param card - Composer visibility and focus owner.
 * @param eligible - Plain idle editor with no pending input or menus.
 * @param review - new object only when the reader qualifies for a history suggestion.
 * @returns Uncommitted suffix and editor gestures.
 */
export function usePrediction(
  sid: string | undefined, running: boolean, draft: string, api: ComposerBarInjected['prediction'],
  actions: InputActions | undefined, card: RefObject<HTMLDivElement | null>, eligible: boolean,
  review?: { turn: number; progress: number },
): { text: string; accept: () => boolean; keyDown: (event: KeyboardEvent) => void } {
  const [hint, setHint] = useState<{ id: string; text: string; sid: string }>()
  const enabled = eligible && !running && Boolean(api)
  const request = useRef(api)
  request.current = api
  const previous = useRef<{ sid: string | undefined; review: typeof review } | undefined>(undefined)
  const started = useRef(false)
  const generation = useRef(0)
  useEffect(() => {
    if (running || previous.current?.sid !== sid) {
      generation.current++
      started.current = false
      setHint(undefined)
    }
    const freshReview = previous.current?.sid === sid && review && review !== previous.current?.review
    previous.current = { sid, review }
    if (!enabled || !sid || (started.current && !freshReview)) return
    const focus = freshReview ? { turn: review.turn, progress: review.progress } : undefined
    const run = () => {
      if (document.hidden || !document.hasFocus() || !card.current?.getClientRects().length) return
      const version = generation.current
      started.current = true
      window.removeEventListener('focus', run)
      // Let the host finish this round even when the composer unmounts or a draft is edited.
      void request.current?.suggest(new AbortController().signal, focus).then((value) => {
        if (value && generation.current === version && previous.current?.sid === sid && started.current) setHint({ ...value, sid })
      }, () => { /* A failed round stays spent until the next send. */ })
    }
    const timer = window.setTimeout(() => {
      window.addEventListener('focus', run)
      run()
    }, focus ? 0 : 300)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', run)
    }
  }, [sid, running, enabled, card, review])

  const text = enabled && hint && hint.sid === sid && hint.text.startsWith(draft) ? hint.text.slice(draft.length) : ''
  function finish(action: 'accepted' | 'dismissed') {
    generation.current++
    if (hint) void api?.feedback(hint.id, action)
    setHint(undefined)
  }
  function accept() {
    if (!text || !actions) return false
    const span = actions.captureInsertion()
    if (span.start !== draft.length || span.end !== draft.length || !actions.insertText(text, span)) return false
    finish('accepted')
    return true
  }
  function keyDown(event: KeyboardEvent) {
    // Some IMEs report only legacy keyCode 229 during composition.
    // oxlint-disable-next-line typescript/no-deprecated
    if (!text || event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented
      || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
      || !(event.target instanceof Element) || !event.target.closest('[data-composer-input]')) return
    if (event.key === 'Escape') finish('dismissed')
    else if (event.key !== 'Tab' || !accept()) return
    event.preventDefault()
    event.stopPropagation()
  }
  return { text, accept, keyDown }
}

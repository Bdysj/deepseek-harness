/** Offer a completion only on the live running-to-idle transition. */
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
 * @returns Uncommitted suffix and editor gestures.
 */
export function usePrediction(
  sid: string | undefined, running: boolean, draft: string, api: ComposerBarInjected['prediction'],
  actions: InputActions | undefined, card: RefObject<HTMLDivElement | null>, eligible: boolean,
): { text: string; accept: () => boolean; keyDown: (event: KeyboardEvent) => void } {
  const previous = useRef({ sid, running })
  const [hint, setHint] = useState<{ id: string; text: string; sid: string }>()
  const enabled = eligible && !running && Boolean(api)
  const request = useRef(api)
  request.current = api
  useEffect(() => {
    const last = previous.current
    previous.current = { sid, running }
    if (!enabled || !sid || last.sid !== sid) {
      setHint(undefined)
      return
    }
    if (!last.running || draft) return
    const controller = new AbortController()
    const cancel = () => { controller.abort(); setHint(undefined) }
    const visible = () => !document.hidden && document.hasFocus() && Boolean(card.current?.getClientRects().length)
    const timer = window.setTimeout(() => {
      if (!visible() || controller.signal.aborted) return
      void request.current?.suggest(controller.signal).then((value) => {
        if (value && visible() && !controller.signal.aborted) setHint({ ...value, sid })
      }, cancel)
    }, 300)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [sid, running, enabled, draft, card])

  const text = enabled && hint && hint.sid === sid && hint.text.startsWith(draft) ? hint.text.slice(draft.length) : ''
  useEffect(() => {
    if (!text && hint) setHint(undefined)
  }, [text, hint])
  function finish(action: 'accepted' | 'dismissed') {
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

/** Settled top-level Markdown only. Never inspect examples inside prose, logs or other fences. */
import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useMarkdownDelegate } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PreviewContext, type Translate } from './context.ts'
import { target } from './targets.ts'
import css from './visual.module.css'

const Visual = lazy(() => import('./Visual.tsx').catch(() => ({ default: ({ original }: { original: ReactNode }) => <>{original}</> })))
const Remote = lazy(() => import('./Remote.tsx').catch(() => ({ default: ({ t }: { t: Translate }) => <p>{t('visual.failure')}</p> })))
const Cards = lazy(() => import('./Cards.tsx').catch(() => ({ default: ({ original }: { original: ReactNode }) => <>{original}</> })))
const emptySubscribe = () => () => undefined

/** @param value - Markdown URL. @returns Only public-looking HTTPS links for consent-gated display. */
export function previewUrl(value: string): URL | undefined {
  if (!/^https:\/\//iu.test(value) || !URL.canParse(value) || value.length > 2048) return
  const url = new URL(value)
  if ([...url.searchParams.keys()].some(key => /token|secret|auth|password|signature|credential|session|api.?key/iu.test(key))) return
  if (url.username || url.password || url.port || !url.hostname.includes('.') ||
    /(?:\.(?:localhost|internal|local|lan|arpa|invalid|home)|\.\d+)\.?$/iu.test(url.hostname)) return
  return url
}

function Resource({ value, type, original, t }: { value: string; type: string; original: ReactNode; t: Translate }) {
  const { fileImages } = useMarkdownDelegate()
  const { covers } = useContext(PreviewContext)
  const subscribe = useCallback((notify: () => void) => covers?.subscribe(notify) ?? emptySubscribe(), [covers])
  const mode = useSyncExternalStore(subscribe, () => covers?.getSnapshot() ?? 'click')
  const box = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(false)
  const url = type === 'link' ? previewUrl(value) : undefined
  const path = url?.pathname ?? value
  const video = /\.(?:mp4|m4v|mov|webm)$/iu.test(path)
  const audio = /\.(?:mp3|ogg|opus|oga|m4a|aac|flac|wav)$/iu.test(path)
  const media = video || audio
  const html = type === 'file' && /\.html?$/iu.test(path)
  const remote = Boolean(url && !media && mode !== 'off')
  const src = url?.href ?? fileImages?.resolve(path)
  useEffect(() => {
    const el = box.current
    if (!el || !remote || mode !== 'visible' || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => { setVisible(Boolean(entry?.isIntersecting)) })
    observer.observe(el)
    return () => { observer.disconnect() }
  }, [remote, mode])
  if (!src || (!media && !html && !remote)) return original
  const playing = show && media && !failed
  const shouldLoad = show || (visible && mode === 'visible')
  return <div ref={box} className={css.resource} data-chat-resource={html ? 'html' : media ? 'media' : 'link'}>
    <div className={css.info}>
      <div className={css.link}>{original}</div>
      {!show && !(remote && shouldLoad) && <button type="button" onClick={() => { setShow(true) }}>
        {media ? t('visual.play') : html ? t('visual.preview') : t('visual.load')}
      </button>}
      {show && <button type="button" onClick={() => { setShow(false); setFailed(false) }}>{t('visual.close')}</button>}
    </div>
    {playing && (video
      ? <video className={css.movie} src={src} controls autoPlay playsInline preload="metadata"
        onError={() => { setFailed(true) }} />
      : <audio className={css.audio} src={src} controls autoPlay preload="metadata" onError={() => { setFailed(true) }} />)}
    {failed && <div role="alert" className={css.notice}>{t('visual.failure')}</div>}
    {html && show && <Suspense fallback={t('visual.loading')}><Visual kind="file" value={src} original={null} t={t} /></Suspense>}
    {remote && shouldLoad && <Suspense fallback={t('visual.loading')}><Remote value={value} t={t} /></Suspense>}
  </div>
}

/** @param t - Chat labels. @returns A per-reply Markdown decorator retaining original nodes as fallback. */
export function decorateReply(t: Translate) {
  const decorate = (kind: string, value: string, original: ReactNode, meta?: string): ReactNode => {
    if (kind === 'file' || kind === 'link') {
      if (kind === 'link' && !previewUrl(value)) return original
      if (kind === 'file' && !/\.(?:mp4|m4v|mov|webm|mp3|ogg|opus|oga|m4a|aac|flac|wav|html?)$/iu.test(value)) return original
      return <Resource key={value} type={kind} value={value} original={original} t={t} />
    }
    const name = kind.replace(/^fence\//u, '')
    if (value.length > 256000 || !['html', 'svg', 'mermaid', 'chart', 'formula', 'math'].includes(name)) return original
    const open = name !== 'html' || /^preview\b/iu.test(meta ?? '')
    return <Suspense fallback={original}><Visual key={value} kind={name} value={value} original={original} t={t} start={open} /></Suspense>
  }
  return Object.assign(decorate, {
    group: (url: string) => {
      if (!previewUrl(url)) return
      const info = target(url)
      return info && (info.kind === 'map' ? 'map' : 'media')
    },
    cards: (links: readonly { url: string; label: string }[], original: ReactNode, sole: boolean) =>
      <Suspense fallback={original}><Cards {...{ links, original, sole, t }} /></Suspense>,
  })
}

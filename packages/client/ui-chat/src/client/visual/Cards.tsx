/** Responsive media rails and provider-specific location cards. */
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useMarkdownDelegate } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PreviewContext, type Translate } from './context.ts'
import { load, videoId } from './Remote.tsx'
import { target } from './targets.ts'
import css from './visual.module.css'

type Entry = { url: string; label: string; address?: string; coordinates?: string }
type Props = { links: readonly Entry[]; original: ReactNode; sole: boolean; t: Translate }
type Information = Awaited<ReturnType<typeof load>>

function clock(seconds?: number) {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return ''
  const minutes = Math.floor(seconds / 60)
  return [minutes >= 60 ? Math.floor(minutes / 60) : undefined, minutes % 60, Math.floor(seconds % 60)]
    .filter(value => value !== undefined).map((value, index) => String(value).padStart(index ? 2 : 1, '0')).join(':')
}

/**
 * Show adjacent videos and social posts in one horizontally scrollable row.
 * @param props - Sanitized links and original Markdown for disabled previews.
 * @returns Cards with a single active player.
 */
export default function Cards({ links, original, sole, t }: Props) {
  const { covers } = useContext(PreviewContext)
  const subscribe = useCallback((notify: () => void) => covers?.subscribe(notify) ?? (() => undefined), [covers])
  const mode = useSyncExternalStore(subscribe, () => covers?.getSnapshot() ?? 'click')
  const [requested, setRequested] = useState(false)
  const [active, setActive] = useState(-1)
  const rail = useRef<HTMLDivElement>(null)
  const select = useCallback((index: number) => { setActive(current => current === index ? -1 : index) }, [])
  const many = links.length > 1
  const maps = target(links[0]?.url ?? '')?.kind === 'map'
  const shift = (direction: number) => {
    const el = rail.current
    if (el) el.scrollBy({ left: direction * ((el.firstElementChild?.clientWidth ?? el.clientWidth) + 14), behavior: 'smooth' })
  }
  if (mode === 'off') return original
  return <section data-text-interaction-exclude="" className={css.collection} data-layout={many ? 'rail' : sole ? 'feature' : 'compact'}>
    {many && <div className={css.controls}>
      <strong>{maps ? t('visual.map') : t('visual.media')} · {links.length}</strong>
      {!maps && mode === 'click' && !requested &&
        <button type="button" onClick={() => { setRequested(true) }}>{t('visual.load')}</button>}
      <button type="button" aria-label={t('visual.prev')} onClick={() => { shift(-1) }}>‹</button>
      <button type="button" aria-label={t('visual.next')} onClick={() => { shift(1) }}>›</button>
    </div>}
    <div ref={rail} className={css.rail} tabIndex={many ? 0 : undefined}>
      {links.map((entry, index) => <Card key={String(index) + entry.url} entry={entry} t={t}
        auto={mode === 'visible' || requested} active={active === index} index={index} select={select} />)}
    </div>
  </section>
}

function Card({ entry, t, auto, active, index, select }: {
  entry: Entry
  t: Translate
  auto: boolean
  active: boolean
  index: number
  select: (index: number) => void
}) {
  const toggle = () => { select(index) }
  const { url, label } = entry
  const item = target(url)
  const { getTriggerProps, openExternalLink } = useMarkdownDelegate()
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [manual, setManual] = useState(false)
  const [info, setInfo] = useState<Information | null>()
  const [duration, setDuration] = useState(0)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const map = item?.kind === 'map'
  const direct = item?.kind === 'direct'
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  const enabled = !map && (manual || auto)
  useEffect(() => {
    const element = ref.current
    if (!element || !auto) return
    const observer = new IntersectionObserver(([entry]) => { setVisible(Boolean(entry?.isIntersecting)) })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [auto])
  useEffect(() => {
    if (!auto || (!map && !direct)) { setReady(false); return }
    const timer = setTimeout(() => { setReady(visible) }, visible ? 280 : 1500)
    return () => { clearTimeout(timer) }
  }, [visible, auto, map, direct])
  const loadNow = enabled && (manual || visible)
  useEffect(() => {
    if (!loadNow || direct || info !== undefined) return
    const id = videoId(new URL(url))
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void load(id ? 'yt:' + id : url, controller.signal).then((result) => {
        if (!controller.signal.aborted) setInfo(result)
      }, () => { if (!controller.signal.aborted) setInfo(null) })
    }, manual ? 0 : 180)
    return () => { clearTimeout(timer); controller.abort() }
  }, [loadNow, manual, url, direct, info])
  if (!item) return null
  const title = label || item.place || info?.title || item.site
  const address = item.address || entry.address
  const gps = item.gps || entry.coordinates
  const timing = clock(duration || info?.duration)
  const link = (children: ReactNode, style: string | undefined) => <a href={url} className={style}
    {...getTriggerProps?.({ kind: 'url', url })} target="_blank" rel="noopener noreferrer"
    onClick={(event) => {
      if (!openExternalLink || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      openExternalLink(url)
    }}>{children}</a>
  const plain = item.kind === 'post' && (failed || info === null || (info && !info.cover))
  const canPlay = Boolean(item.frame || direct)
  const reset = () => {
    if (active) { toggle(); return }
    setManual(false)
    setInfo(undefined)
    setFailed(false)
  }
  const poster = <div className={css.poster} {...getTriggerProps?.({ kind: 'url', url })}>
    {direct && (manual || ready || active) && !failed ? <video key={String(active)} src={url} playsInline controls={active}
      autoPlay={active} preload="metadata" onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration) }}
      onError={() => { setFailed(true) }} />
      : active && item.frame ? <iframe title={title} src={item.frame} allowFullScreen sandbox="allow-scripts allow-same-origin allow-presentation"
        referrerPolicy="strict-origin-when-cross-origin" />
        : info?.cover && !failed ? <img src={info.cover} alt="" decoding="async" onError={() => { setFailed(true) }} />
          : <span>{item.site}</span>}
    {!active && <>
      {timing && <small>{timing}</small>}
      {canPlay && !failed ? <button type="button" className={css.center} aria-label={t('visual.play')} onClick={toggle}>▶</button>
        : link('↗', css.center)}
    </>}
  </div>
  return <div ref={ref} className={css.tile} data-chat-resource="link" data-kind={item.kind} data-plain={plain || undefined} data-active={active || undefined}>
    {!map && !plain && poster}
    {map && (active || auto) && <div className={css.pin}>
      {(active || ready) && <iframe className={css.map} src={item.frame} title={title} referrerPolicy="no-referrer"
        tabIndex={active ? 0 : -1} sandbox="allow-scripts allow-same-origin" />}
      {!active && <button type="button" aria-label={t('visual.map')} onClick={toggle} />}
    </div>}
    <div className={css.caption}>
      {map && <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="3" />
      </svg>}
      <div className={css.details}>
        {link(title, css.headline)}
        {map && address && address !== title && <div title={address}>{address}</div>}
        {map && gps && <div>{gps}</div>}
        {!plain && <div>{map && item.place && title !== item.place ? item.place + ' · ' : ''}
          {failed || info === null ? t('visual.unavailable') : info?.description || (title !== item.site ? item.site : t('visual.open'))}</div>}
      </div>
      {map ? (active || !auto) && <button type="button" onClick={toggle}>{t(active ? 'visual.close' : 'visual.map')}</button>
        : plain ? null
          : active || manual ? <button type="button" onClick={reset}>{t('visual.close')}</button>
            : !enabled ? <button type="button" onClick={() => { setManual(true) }}>{t('visual.load')}</button>
              : info === null && <button type="button" onClick={() => { setInfo(undefined); setManual(true) }}>{t('visual.retry')}</button>}
    </div>
  </div>
}

/** Metadata is ephemeral. Neither player URLs nor thumbnails enter Session history. */
import { useEffect, useState } from 'react'
import type { Translate } from './context.ts'
import css from './visual.module.css'

type Metadata = { duration?: number | undefined; title: string; description: string; cover?: string | undefined }
const cache = new Map<string, { at: number; data: Metadata }>()

/** Match supported YouTube links.
 * @param url - Parsed URL.
 * @returns A canonical YouTube ID on supported origins.
 */
export function videoId(url: URL): string | undefined {
  if (!/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)$/u.test(url.hostname)) return
  const id = url.hostname.endsWith('youtu.be') ? url.pathname.slice(1) : url.pathname === '/watch'
    ? url.searchParams.get('v') : /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/u.exec(url.pathname)?.[1]
  return id && /^[\w-]{11}$/u.test(id) ? id : undefined
}

const pending = new Set<Promise<Metadata>>()

/**
 * Bound simultaneous requests while a carousel moves across a long response.
 * @param key - Public link or YouTube identifier.
 * @param signal - Visible card lifetime.
 * @returns Only presentation fields.
 */
export async function load(key: string, signal: AbortSignal): Promise<Metadata> {
  while (pending.size >= 3) await Promise.race([...pending].map(item => item.catch(() => null)))
  signal.throwIfAborted()
  const task = fetchCard(key, signal)
  pending.add(task)
  try { return await task } finally { pending.delete(task) }
}

async function fetchCard(key: string, signal: AbortSignal) {
  const recent = cache.get(key)
  if (recent && Date.now() - recent.at < 600000) return recent.data
  const result = await fetch(new URL('api/link-preview', document.baseURI), {
    method: 'POST', headers: { 'X-DSH-Link-Preview': '1' }, body: key, signal,
  })
  if (!result.ok) throw new Error('Cover unavailable')
  const response: unknown = await result.json()
  if (!response || typeof response !== 'object' || !('title' in response) || typeof response.title !== 'string') throw new Error('Invalid metadata')
  const data = {
    title: response.title,
    duration: 'duration' in response && typeof response.duration === 'number' ? response.duration : undefined,
    description: 'description' in response && typeof response.description === 'string' ? response.description : '',
    cover: 'cover' in response && typeof response.cover === 'string' && /^data:image\/(?:webp|png|jpeg);base64,/u.test(response.cover)
      ? response.cover : undefined,
  }
  if (cache.size >= 16) cache.delete(cache.keys().next().value ?? '')
  cache.set(key, { at: Date.now(), data })
  return data
}

/** @param props - Public page selected for preview. @returns A static card with optional click-to-play. */
export default function Remote({ value, t }: { value: string; t: Translate }) {
  const url = new URL(value)
  const id = videoId(url)
  const key = id ? 'yt:' + id : url.href
  const [info, setInfo] = useState<Metadata | null>()
  const [play, setPlay] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void load(key, controller.signal).then((data) => { if (!controller.signal.aborted) setInfo(data) },
      () => { if (!controller.signal.aborted) setInfo(null) })
    return () => { controller.abort() }
  }, [key])
  if (info === undefined) return <div className={css.notice} role="status">{t('visual.loading')}</div>
  if (play && id) return <iframe className={css.movie} title={info?.title || url.hostname}
    src={'https://www.youtube-nocookie.com/embed/' + id} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
    sandbox="allow-scripts allow-same-origin allow-presentation" />
  return <div className={id ? css.youtube : css.metadata}>
    {info?.cover && <img src={info.cover} alt="" decoding="async" loading="lazy" />}
    <div className={css.notice}>
      <strong>{info ? info.title || url.hostname : t('visual.failure')}</strong>
      {info?.description && <div>{info.description}</div>}
      {id && <button type="button" onClick={() => { setPlay(true) }}>{t('visual.play')}</button>}
    </div>
  </div>
}

/** Audio and video use the same versioned file endpoint as local images. */
import { useCallback, useEffect, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { fileMediaUrl } from '@deepseek-ai/dsh-util-workspace-path'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DocumentPreviewProps } from './document/contract.ts'
import { locales } from './media/locale.ts'
import { hostFileOf } from './rpc.ts'

const id = '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/media'
const extensions = ['mp4', 'webm', 'm4v', 'mov', 'mp3', 'wav', 'ogg', 'opus', 'm4a', 'aac', 'flac', 'oga']
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Sidebar audio and video controls. */
    documentMedia: keyof typeof locales.en
  }
}

function Media({ content, resourceAddress, t }: DocumentPreviewProps & PropsLocale<'documentMedia'>) {
  const path = hostFileOf(resourceAddress).path
  const src = fileMediaUrl(document.baseURI, path)
  if (!src || content.kind !== 'renderer') return <p role="alert">{t('error')}</p>
  return <Playback key={String(content.revision) + src} src={src} content={content}
    video={/\.(mp4|webm|m4v|mov)$/iu.test(path)} error={t('error')} />
}

function Playback({ src, content, error, video }: {
  src: string
  content: Extract<DocumentPreviewProps['content'], { kind: 'renderer' }>
  error: string
  video: boolean
}) {
  const [media, setMedia] = useState<URL | null>()
  useEffect(() => {
    const controller = new AbortController()
    void fetch(src, { method: 'HEAD', signal: controller.signal }).then((response) => {
      if (!controller.signal.aborted) setMedia(response.ok && response.url ? new URL(response.url) : null)
    }, () => { if (!controller.signal.aborted) setMedia(null) })
    return () => { controller.abort() }
  }, [src])
  const failed = media === null
  const { failed: reportFailure } = content
  useEffect(() => { if (failed) reportFailure() }, [failed, reportFailure])
  const ready = useCallback(() => { if (media) content.loaded(media.searchParams.get('v') ?? '') }, [content, media])
  const fail = useCallback(() => { setMedia(null) }, [])
  if (failed) return <p role="alert">{error}</p>
  if (!media) return null
  const Player = video ? 'video' : 'audio'
  return <div style={{ display: 'grid', width: '100%', height: '100%', placeItems: 'center' }}>
    <Player src={media.href} controls preload="metadata"
      style={{ width: '100%', maxHeight: '100%', minWidth: 0 }}
      onLoadedMetadata={ready} onError={fail} />
  </div>
}

/** @param ctx - Active sidebar registrations. */
export function registerMedia(ctx: Context) {
  const t = ctx.locale.bind('documentMedia')
  ctx.effect(() => ctx.locale.register('documentMedia', locales))
  ctx.effect(() => ctx.documentPreviews.register({
    id, title: () => t('title'), extensions, binaryExtensions: extensions, priority: 'builtin', loading: 'renderer',
  }))
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({
    name: 'sidebar.right.tab.document', key: id, locale: 'documentMedia',
  }, Media)))
}

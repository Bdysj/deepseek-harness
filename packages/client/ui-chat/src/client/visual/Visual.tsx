/** Deferred visual surfaces for one completed response. */
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { PreviewContext, type Translate } from './context.ts'
import { Chart, chartData } from './Chart.tsx'
import css from './visual.module.css'

const policy = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data:; frame-src \'none\'; form-action \'none\'; base-uri \'none\'; connect-src \'none\'">'
const queue: Array<() => void> = []
let busy = false

function next() {
  if (!busy) queue.shift()?.()
}

function renderDiagram(text: string, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const run = () => {
      busy = true
      void import('./diagram.ts').then(module => module.diagram(text, signal)).then(resolve, reject).finally(() => {
        busy = false
        next()
      })
    }
    queue.push(run)
    signal.addEventListener('abort', () => {
      const index = queue.indexOf(run)
      if (index !== -1) { queue.splice(index, 1); reject(new Error('Offscreen')) }
    }, { once: true })
    next()
  })
}

async function readHtml(src: string, signal: AbortSignal) {
  const response = await fetch(src, { signal })
  if (!response.ok || Number(response.headers.get('content-length')) > 1000000) throw new Error('Cannot preview')
  const value = await response.text()
  if (value.length > 1000000) throw new Error('Too large')
  return value
}

function download(value: string, extension: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([value], { type: 'application/octet-stream' }))
  a.download = 'preview.' + extension
  a.click()
  window.setTimeout(() => { URL.revokeObjectURL(a.href) }, 20000)
}

/** @param props - Source and unmodified Markdown fallback. @returns A preview with explicit source and execution controls. */
export default function Visual({ kind, value, original, t, start = true }: {
  kind: string
  value: string
  original: ReactNode
  t: Translate
  start?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState(start)
  const [running, setRunning] = useState(false)
  const [visible, setVisible] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [result, setResult] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const { prepareHtml, allowPrototype } = useContext(PreviewContext)
  const math = kind === 'formula' || kind === 'math'
  const html = kind === 'html' || kind === 'file'
  const graphic = kind === 'mermaid' || kind === 'svg'
  const active = preview && (visible || full)
  const code = kind === 'file' ? result : value
  const svg = kind === 'mermaid' ? result : kind === 'svg' ? value : undefined
  useEffect(() => {
    const el = box.current
    if (!el || math) return
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    let timer: number | undefined
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer)
      if (entry?.isIntersecting) {
        timer = window.setTimeout(() => { setVisible(true) }, kind === 'mermaid' || html ? 160 : 0)
      } else {
        setVisible(false)
        setRunning(false)
      }
    }, { rootMargin: '140px' })
    observer.observe(el)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [math, kind, html])
  useEffect(() => {
    const el = box.current
    const changed = () => { setFull(document.fullscreenElement === el) }
    if (!full) return
    document.addEventListener('fullscreenchange', changed)
    return () => { document.removeEventListener('fullscreenchange', changed) }
  }, [full])
  useEffect(() => {
    if (!active || result !== undefined || failed || (kind !== 'mermaid' && kind !== 'file')) return
    const controller = new AbortController()
    const { signal } = controller
    const work = kind === 'file' ? readHtml(value, signal) : renderDiagram(value, signal)
    void work.then((data) => { if (!signal.aborted) setResult(data) }, () => { if (!signal.aborted) setFailed(true) })
    return () => { controller.abort() }
  }, [kind, value, active, result, failed])
  const frame = useMemo(() => {
    if (!html || !active || !code) return
    if (running) return policy + code
    try {
      return prepareHtml?.(new TextEncoder().encode(code))
    } catch {
      return undefined
    }
  }, [html, code, active, prepareHtml, running])
  const chart = useMemo(() => kind === 'chart' ? chartData(value) : undefined, [kind, value])
  const error = failed || (kind === 'chart' && !chart) || (active && html && code !== undefined && !frame)
  const title = math ? t('visual.formula') : graphic ? t('visual.diagram') : html ? t('visual.html') : t('visual.chart')
  const view = svg && /\bviewBox\s*=\s*["']\s*[-.\d]+[ ,]+[-.\d]+[ ,]+([.\d]+)[ ,]+([.\d]+)/iu.exec(svg)
  const ratio = view && Number(view[2]) > 0 ? Number(view[1]) / Number(view[2]) : undefined
  const expand = () => {
    const action = full ? document.exitFullscreen() : box.current?.requestFullscreen()
    void action?.then(() => { setFull(document.fullscreenElement === box.current) }, () => { setZoom(1.5) })
  }
  const tools = <>
    {preview && <button type="button" aria-label={t('visual.zoomOut')} disabled={zoom <= (graphic ? 0.1 : 0.5)}
      onClick={() => { setZoom(Math.max(graphic ? 0.1 : 0.5, zoom - 0.25)) }}>−</button>}
    {preview && <button type="button" aria-label={t('visual.reset')} onClick={() => { setZoom(1) }}>{graphic && zoom === 1 ? t('visual.fit') : Math.round(zoom * 100).toString() + '%'}</button>}
    {preview && <button type="button" aria-label={t('visual.zoomIn')} disabled={zoom >= (graphic ? 5 : 3)}
      onClick={() => { setZoom(zoom < 0.25 ? 0.25 : zoom + 0.25) }}>+</button>}
    {preview && <button type="button" aria-label={t(full ? 'visual.close' : 'visual.expand')} onClick={expand}>{full ? '×' : '⛶'}</button>}
  </>
  if (math) return <div ref={box} className={css.formula}>
    <div className={css.tools} data-text-interaction-exclude="" data-markdown-toolbar="">
      <button type="button" onClick={() => {
        void navigator.clipboard.writeText(value).then(() => { setCopied(true) }, () => { setCopied(false) })
      }}>{t(copied ? 'visual.copied' : 'visual.copy')}</button>{tools}
    </div>
    <div className={css.equation} style={{ fontSize: String(zoom) + 'em' }}>{original}</div>
  </div>
  return <div ref={box} className={css.panel} data-chat-visual={kind}>
    <div className={css.tools}>
      <strong>{title}</strong>
      {kind !== 'file' && <button type="button" onClick={() => { setPreview(!preview); setRunning(false) }}>
        {t(preview ? 'visual.source' : 'visual.preview')}</button>}
      {html && preview && !error && allowPrototype?.() && code && <button type="button" title={t('visual.untrusted')}
        onClick={() => { setRunning(!running) }}>{t(running ? 'visual.stop' : 'visual.run')}</button>}
      {tools}
      {(svg || code) && <button type="button" onClick={() => {
        download(svg ?? code ?? '', svg ? 'svg' : html ? 'html' : kind === 'chart' ? 'json' : 'mmd')
      }}>{t('visual.download')}</button>}
    </div>
    {!preview ? original : error ? <><div role="alert" className={css.notice}>{t(kind === 'chart' ? 'visual.chartInvalid' : 'visual.failure')}</div>{original}</>
      : <div className={css.stage} data-html={html || undefined} data-graphic={graphic || undefined}
        data-chart={kind === 'chart' || undefined} style={graphic && ratio ? { aspectRatio: ratio } : undefined}>
        {active && <div className={css.canvas} style={{
          width: String(zoom * 100) + '%', height: graphic ? String(zoom * 100) + '%' : undefined,
        }}>
          {frame && <iframe key={String(running)} title={title} srcDoc={frame} sandbox={running ? 'allow-scripts' : ''} referrerPolicy="no-referrer" />}
          {chart && <Chart data={chart} />}
          {svg && <img src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} alt={title}
            decoding="async" onError={() => { setFailed(true) }} />}
          {!frame && !chart && !svg && <div role="status" className={css.notice}>{t('visual.loading')}</div>}
        </div>}
      </div>}
  </div>
}

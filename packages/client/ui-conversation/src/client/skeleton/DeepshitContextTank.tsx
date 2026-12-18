/**
 * Adopted Deepshit Context Occupancy visuals (0% -> 90%+ MAX):
 * - Bottom dock icon: outer progress ring + swelling/breathing mini poop that turns red & trembles at >= 90%.
 * - Popover stage: glass pressure tank with 90% danger line, elastic inflation entrance, lid pop & cracks at >= 90%.
 */
import { memo, useEffect, useRef, type ReactNode } from 'react'
import type { ComposerBarProps } from '../contract/slots.ts'
import css from './DeepshitContextTank.module.css'

const C = {
  ink: '#15234A',
  poopMain: '#995A2A',
  poopShade: '#723F1A',
  poopHot: '#C64829',
  poopHotShade: '#882A14',
  poopInk: '#261307',
  burstYellow: '#FFE14A',
  burstCoral: '#FF6363',
  gold: '#FFD43B',
  cheek: '#FF8DA3',
} as const

const POOP_B_F = 'M -31.5 -20 C -37.5 -13, -34.5 -1, -22.5 0 L 22.5 0 C 34.5 -1, 37.5 -13, 31.5 -20 '
  + 'C 27.5 -25, 18.5 -26, 0.5 -26 C -17.5 -26, -27.5 -25, -31.5 -20 Z'
const POOP_B_S = 'M -31.5 -9 C -29.5 -3, -24.5 0, -19.5 0 L 20.5 0 C 26.5 0, 31.5 -3, 33.5 -9 '
  + 'C 20.5 -6, -17.5 -6, -31.5 -9 Z'
const POOP_B_L = 'M -31.5 -20 C -37.5 -13, -34.5 -1, -22.5 0 L 22.5 0 C 34.5 -1, 37.5 -13, 31.5 -20'
const POOP_M_F = 'M -24.5 -41 C -31.5 -36, -30.5 -22, -18.5 -21 L 19.5 -21 C 31.5 -22, 32.5 -36, 25.5 -41 '
  + 'C 20.5 -45, 10.5 -46, 0.5 -46 C -9.5 -46, -19.5 -45, -24.5 -41 Z'
const POOP_M_S = 'M -27.5 -29 C -25.5 -24, -21.5 -22, -15.5 -22 L 17.5 -22 C 23.5 -22, 27.5 -24, 29.5 -29 '
  + 'C 15.5 -26, -13.5 -26, -27.5 -29 Z'
const POOP_M_L = 'M -24.5 -41 C -32.5 -35, -30.5 -22, -19.5 -21 C -6.5 -19, 7.5 -19, 20.5 -21 '
  + 'C 31.5 -22, 33.5 -35, 25.5 -41'
const POOP_T_F = 'M -18.5 -43 C -23.5 -53, -14.5 -61, -3.5 -62 C -4.5 -72, 1.5 -79, 11.5 -79 '
  + 'C 6.5 -73, 7.5 -66, 12.5 -61 C 21.5 -58, 25.5 -51, 19.5 -43 Z'
const POOP_T_S = 'M -17.5 -47 C -7.5 -44, 8.5 -44, 18.5 -47 L 17.5 -43 L -16.5 -43 Z'
const POOP_T_L = 'M -18.5 -43 C -23.5 -53, -14.5 -61, -3.5 -62 C -4.5 -72, 1.5 -79, 11.5 -79 '
  + 'C 6.5 -73, 7.5 -66, 12.5 -61 C 21.5 -58, 25.5 -51, 19.5 -43 C 9.5 -40, -8.5 -40, -18.5 -43 Z'

interface CachedPaths {
  bf: Path2D
  bs: Path2D
  bl: Path2D
  mf: Path2D
  ms: Path2D
  ml: Path2D
  tf: Path2D
  ts: Path2D
  tl: Path2D
}

let cachedPaths: CachedPaths | null = null

function getPoopPaths(): CachedPaths | null {
  if (typeof Path2D === 'undefined') return null
  cachedPaths ??= {
    bf: new Path2D(POOP_B_F),
    bs: new Path2D(POOP_B_S),
    bl: new Path2D(POOP_B_L),
    mf: new Path2D(POOP_M_F),
    ms: new Path2D(POOP_M_S),
    ml: new Path2D(POOP_M_L),
    tf: new Path2D(POOP_T_F),
    ts: new Path2D(POOP_T_S),
    tl: new Path2D(POOP_T_L),
  }
  return cachedPaths
}

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
const easeOutBack = (t: number, s = 1.8): number => {
  const x = clamp(t, 0, 1) - 1
  return 1 + x * x * ((s + 1) * x + s)
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface TankMood {
  readonly face: 'cute' | 'squish' | 'panic'
  readonly hot: boolean
  readonly max: boolean
  readonly state: 'roomy' | 'swelling' | 'tight' | 'overflow'
}

function contextMood(percent: number): TankMood {
  if (percent < 35) {
    return {
      face: 'cute',
      hot: false,
      max: false,
      state: 'roomy',
    }
  }
  if (percent < 70) {
    return {
      face: 'squish',
      hot: false,
      max: false,
      state: 'swelling',
    }
  }
  if (percent < 90) {
    return {
      face: 'panic',
      hot: true,
      max: false,
      state: 'tight',
    }
  }
  return {
    face: 'panic',
    hot: true,
    max: true,
    state: 'overflow',
  }
}

function drawPoopBase(ctx: CanvasRenderingContext2D, hot: boolean): void {
  const paths = getPoopPaths()
  if (paths === null) return
  const m = hot ? C.poopHot : C.poopMain
  const s = hot ? C.poopHotShade : C.poopShade
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.fillStyle = m
  ctx.fill(paths.bf)
  ctx.fillStyle = s
  ctx.fill(paths.bs)
  ctx.fillStyle = m
  ctx.fill(paths.mf)
  ctx.fillStyle = s
  ctx.fill(paths.ms)
  ctx.fillStyle = m
  ctx.fill(paths.tf)
  ctx.fillStyle = s
  ctx.fill(paths.ts)
  ctx.strokeStyle = C.poopInk
  ctx.lineWidth = 7
  ctx.stroke(paths.bl)
  ctx.stroke(paths.ml)
  ctx.stroke(paths.tl)
}

/**
 * Render the local mascot artwork for use as a decorative mark beside text.
 * @param props - the consumer's sizing and animation class.
 * @returns the mascot with the same contours and palette as the context meter.
 */
export function DeepshitPoopMark({ className }: { className?: string | undefined }) {
  return (
    <svg className={className} viewBox="-40 -85 80 90" fill="none" aria-hidden="true">
      <path d={POOP_B_F} fill={C.poopMain} />
      <path d={POOP_B_S} fill={C.poopShade} />
      <path d={POOP_M_F} fill={C.poopMain} />
      <path d={POOP_M_S} fill={C.poopShade} />
      <path d={POOP_T_F} fill={C.poopMain} />
      <path d={POOP_T_S} fill={C.poopShade} />
      <path d={`${POOP_B_L} ${POOP_M_L} ${POOP_T_L}`} stroke={C.poopInk} strokeWidth={7}
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function drawBurst(ctx: CanvasRenderingContext2D, cx: number, cy: number, ro: number, ri: number, rot: number): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)
  const poly = (n: number, r1: number, r2: number, fill: string, stroke: string | null): void => {
    ctx.beginPath()
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2
      const r = i % 2 === 0 ? r1 : r2
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    if (stroke !== null) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = 4
      ctx.lineJoin = 'round'
      ctx.stroke()
    }
  }
  poly(12, ro, ri, C.burstYellow, C.ink)
  poly(10, ro * 0.65, ri * 0.58, C.burstCoral, null)
  ctx.restore()
}

function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.fillStyle = C.gold
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.moveTo(-14, 4)
  ctx.lineTo(-16, -12)
  ctx.lineTo(-6, -4)
  ctx.lineTo(0, -16)
  ctx.lineTo(6, -4)
  ctx.lineTo(16, -12)
  ctx.lineTo(14, 4)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

function drawFlies(ctx: CanvasRenderingContext2D, cx: number, cy: number, count: number, spread: number, t: number): void {
  for (let f = 0; f < count; f++) {
    const ang = t * (4.2 + f * 0.8) + f * 2.1
    const fx = cx + Math.cos(ang) * (spread + f * 9)
    const fy = cy + Math.sin(ang * 2) * 11 - f * 5
    ctx.fillStyle = '#E6F2FF'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.ellipse(fx - 3, fy - 3, 4.4, 2.4, -0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(fx + 3, fy - 2.5, 4.2, 2.3, 0.45, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.ink
    ctx.beginPath()
    ctx.ellipse(fx, fy + 1, 3.2, 2.5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawDockFrame(ctx: CanvasRenderingContext2D, percent: number, t: number): void {
  ctx.clearRect(0, 0, 44, 44)
  const fillRatio = clamp(percent / 90, 0, 1)
  const isDanger = percent >= 90

  ctx.save()
  ctx.strokeStyle = isDanger ? '#EF4444' : percent >= 70 ? '#F59E0B' : '#8894A8'
  ctx.globalAlpha = isDanger ? 0.55 + Math.sin(t * 14) * 0.45 : 0.35
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(22, 22, 19, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.strokeStyle = isDanger ? '#EF4444' : percent >= 70 ? '#F59E0B' : '#4A80F5'
  ctx.beginPath()
  ctx.arc(22, 22, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (clamp(percent, 0, 100) / 100))
  ctx.stroke()
  ctx.restore()

  const baseS = 0.21 + fillRatio * 0.16
  const jiggle = Math.sin(t * (4 + fillRatio * 12)) * (0.04 + fillRatio * 0.08)
  const shakeX = isDanger ? Math.sin(t * 36) * 1.8 : 0
  ctx.save()
  ctx.translate(22 + shakeX, 35)
  ctx.rotate(isDanger ? Math.sin(t * 24) * 0.12 : 0)
  ctx.scale(baseS * (1 + jiggle), baseS * (1 - jiggle))
  drawPoopBase(ctx, isDanger)
  ctx.restore()
}

function drawTankStageFrame(
  ctx: CanvasRenderingContext2D,
  percent: number,
  t: number,
  openAgeSec: number,
  inkColor: string,
): void {
  ctx.clearRect(0, 0, 184, 168)
  const fillRatio = clamp(percent / 90, 0, 1)
  const mood = contextMood(percent)
  const intro = easeOutBack(clamp(openAgeSec / 0.45, 0, 1), 1.8)

  const tx = 28
  const ty = 34
  const tw = 128
  const th = 120
  if (mood.max) drawBurst(ctx, 92, 96, 70 + Math.sin(t * 10) * 4, 44, t * 0.7)

  ctx.save()
  ctx.fillStyle = inkColor
  ctx.globalAlpha = 0.06
  ctx.beginPath()
  ctx.roundRect(tx, ty, tw, th, 16)
  ctx.fill()
  ctx.globalAlpha = 0.25
  ctx.strokeStyle = inkColor
  ctx.lineWidth = 2
  for (const frac of [0.25, 0.5, 0.75]) {
    const ly = ty + th - th * frac
    ctx.beginPath()
    ctx.moveTo(tx + 4, ly)
    ctx.lineTo(tx + 14, ly)
    ctx.stroke()
  }
  const redY = ty + th * 0.12
  ctx.globalAlpha = 0.78
  ctx.strokeStyle = '#EF4444'
  ctx.setLineDash([5, 4])
  ctx.beginPath()
  ctx.moveTo(tx + 4, redY)
  ctx.lineTo(tx + tw - 4, redY)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()

  const targetScale = 0.62 + Math.pow(fillRatio, 0.85) * 0.70
  const scale = targetScale * intro
  const breath = Math.sin(t * (3.6 + fillRatio * 6.5)) * (0.04 + fillRatio * 0.055)
  const sx = scale * (1 + breath)
  const sy = scale * (1 - breath * 0.85)
  const shakeX = mood.max ? Math.sin(t * 42) * 3.5 : fillRatio > 0.7 ? Math.sin(t * 28) * 1.6 : 0
  const rot = mood.max ? Math.sin(t * 18) * 0.07 : Math.sin(t * 2.5) * 0.04

  ctx.save()
  if (!mood.max) {
    ctx.beginPath()
    ctx.roundRect(tx + 2, ty + 2, tw - 4, th - 4, 14)
    ctx.clip()
  }
  ctx.translate(92 + shakeX, ty + th - 6)
  ctx.rotate(rot)
  ctx.scale(sx, sy)
  drawPoopBase(ctx, mood.hot)

  if (mood.face === 'cute') {
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.arc(-10, -29, 5.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(10, -29, 5.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(-9.5, -29, 2.3, 0, Math.PI * 2)
    ctx.arc(10.5, -29, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = C.cheek
    ctx.beginPath()
    ctx.ellipse(-17, -23, 3.6, 2.2, 0, 0, Math.PI * 2)
    ctx.ellipse(17, -23, 3.6, 2.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(0, -24, 4.2, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.stroke()
  } else if (mood.face === 'squish') {
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.ellipse(-10.5, -29, 6.2, 6.4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(10.5, -29, 6.2, 6.4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(-10.5, -28.5, 2.5, 0, Math.PI * 2)
    ctx.arc(10.5, -28.5, 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(-8, -19)
    ctx.quadraticCurveTo(0, -22, 8, -19)
    ctx.stroke()
  } else {
    const j = Math.sin(t * 32) * 1.5
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.ellipse(-11, -30, 7.2, 8.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(11, -30, 7.2, 8.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(-11 + j, -30, 2.3, 0, Math.PI * 2)
    ctx.arc(11 - j, -30, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3B1218'
    ctx.beginPath()
    ctx.ellipse(0, -16, 9.5, 6.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  if (mood.max) drawCrown(ctx, 4, -81, 0.14 + Math.sin(t * 7) * 0.08)
  ctx.restore()

  ctx.save()
  ctx.strokeStyle = mood.max ? '#EF4444' : inkColor
  ctx.globalAlpha = mood.max ? 0.9 : 0.35
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(tx, ty, tw, th, 16)
  ctx.stroke()
  const lidLift = mood.max ? 14 + Math.sin(t * 16) * 3 : 0
  const lidRot = mood.max ? -0.18 + Math.sin(t * 14) * 0.05 : 0
  ctx.translate(92, ty - lidLift)
  ctx.rotate(lidRot)
  ctx.fillStyle = mood.max ? '#EF4444' : inkColor
  ctx.globalAlpha = mood.max ? 0.85 : 0.28
  ctx.beginPath()
  ctx.roundRect(-38, -7, 76, 9, 4)
  ctx.fill()
  ctx.restore()

  if (mood.max) {
    ctx.save()
    ctx.strokeStyle = '#FFE14A'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(tx + tw - 2, ty + 36)
    ctx.lineTo(tx + tw - 18, ty + 48)
    ctx.lineTo(tx + tw - 10, ty + 62)
    ctx.stroke()
    ctx.restore()
    drawFlies(ctx, 92, 46, 3, 52, t)
  } else if (fillRatio > 0.45) {
    drawFlies(ctx, 92, 54, fillRatio > 0.72 ? 2 : 1, 40, t)
  }
}

/** Always-on bottom composer dock icon: outer progress ring + swelling poop that warns at >= 90%. */
export const DeepshitContextDockIcon = memo(function DeepshitContextDockIcon({ percent }: { readonly percent: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    if (prefersReducedMotion()) {
      drawDockFrame(ctx, percent, 0)
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawDockFrame(ctx, percent, now / 1000)
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [percent])

  return (
    <canvas
      ref={canvasRef}
      width={44}
      height={44}
      className={css.dockIcon}
      data-deepshit-context-icon=""
      aria-hidden="true"
    />
  )
})

/** Compact glass pressure tank stage embedded inside the ContextMeter dialog, housing the segmented bar. */
export const DeepshitContextTankStage = memo(function DeepshitContextTankStage({
  percent,
  t,
  bar,
}: {
  readonly percent: number
  readonly t: ComposerBarProps['t']
  readonly bar: ReactNode
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const openAtRef = useRef(performance.now())
  const mood = contextMood(percent)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    const readInk = (): string => getComputedStyle(canvas).color || '#8894A8'
    if (prefersReducedMotion()) {
      drawTankStageFrame(ctx, percent, 0.5, 1, readInk())
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawTankStageFrame(ctx, percent, now / 1000, Math.max(0, (now - openAtRef.current) / 1000), readInk())
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [percent])

  return (
    <div className={css.stageCard} data-deepshit-context-stage={mood.max ? 'max' : 'normal'}>
      <canvas ref={canvasRef} width={184} height={168} className={css.stageCanvas} aria-hidden="true" />
      <div className={css.stageMeta}>
        <span className={css.statusTitle} data-danger={mood.max ? 'true' : undefined}>
          {t(`context.tank.${mood.state}.title`)}
        </span>
        <span className={css.statusDesc}>{t(`context.tank.${mood.state}.description`, { free: Math.max(0, 100 - percent) })}</span>
        <div className={css.barSlot}>
          {bar}
          <div className={css.scaleRow} aria-hidden="true">
            <span>0%</span>
            <span className={css.maxMark}>100%</span>
          </div>
        </div>
      </div>
    </div>
  )
})

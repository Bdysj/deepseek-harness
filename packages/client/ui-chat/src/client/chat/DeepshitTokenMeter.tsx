/**
 * Deepshit 5-stage Token Usage evolution (0 -> 100M+):
 * - Always-on bottom dock icon that live-morphs into the current evolution character & pops on turn jumps.
 * - Click-open popover stage featuring 5 distinct cartoon characters with entrance gags and progress roadmap.
 */
import { memo, useEffect, useRef } from 'react'
import css from './DeepshitTokenMeter.module.css'

type PoopTone = 'baby' | 'brown' | 'gold' | 'flame' | 'cosmic'

export interface TokenEvolutionTier {
  readonly lv: 1 | 2 | 3 | 4 | 5
  readonly tone: PoopTone
  readonly nameZh: string
  readonly nameEn: string
  readonly descZh: string
  readonly descEn: string
  readonly nextM: number | null
  readonly nextNameZh: string | null
  readonly nextNameEn: string | null
  readonly color: string
  readonly bg: string
  readonly barBackground: string
  readonly fx: string
  readonly progressPct: number
}

const C = {
  ink: '#15234A',
  spout: '#74C5FF',
  cheek: '#FF8DA3',
  poopMain: '#995A2A',
  poopShade: '#723F1A',
  poopBaby: '#B0703B',
  poopBabyShade: '#844F22',
  poopGold: '#F0B429',
  poopGoldShade: '#BA7D10',
  poopFlame: '#E04D24',
  poopFlameShade: '#9B2711',
  poopCosmic: '#7C4DFF',
  poopCosmicShade: '#4F28C9',
  poopInk: '#261307',
  stink: '#8CC447',
  leaf: '#4ADE80',
  burstYellow: '#FFE14A',
  burstCoral: '#FF6363',
  gold: '#FFD43B',
  cape: '#E11D48',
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
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const easeOutBack = (t: number, s = 1.65): number => {
  const x = clamp(t, 0, 1) - 1
  return 1 + x * x * ((s + 1) * x + s)
}
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3)

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function formatCompactMillions(tokens: number): string {
  if (tokens >= 1_000_000) {
    const val = tokens / 1_000_000
    return `${val.toFixed(val >= 100 ? 0 : 1).replace(/\.0$/, '')}M`
  }
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(tokens))
}

/** Map cumulative session tokens (0 -> 100M+) to one of 5 expressive evolution tiers. */
export function tokenEvolutionTier(totalTokens: number): TokenEvolutionTier {
  const m = Math.max(0, totalTokens) / 1_000_000
  if (m < 1) {
    return {
      lv: 1,
      tone: 'baby',
      nameZh: 'Lv.1 嫩芽蛋坨',
      nameEn: 'Lv.1 Sprout Baby',
      descZh: '刚破壳蹦跶的小萌坨，随便挥霍！',
      descEn: 'Freshly hatched baby poop — spend freely!',
      nextM: 1,
      nextNameZh: '打工人坨 1M',
      nextNameEn: 'Worker 1M',
      color: '#4ADE80',
      bg: 'rgba(74, 222, 128, 0.16)',
      barBackground: '#4ADE80',
      fx: '♪',
      progressPct: clamp(m * 100, 4, 100),
    }
  }
  if (m < 10) {
    return {
      lv: 2,
      tone: 'brown',
      nameZh: 'Lv.2 摸鱼打工人坨',
      nameEn: 'Lv.2 Coffee Grinder',
      descZh: '绑头带端咖啡，百万 Token 肝起来了！',
      descEn: 'Headband on, coffee ready — million-token grind!',
      nextM: 10,
      nextNameZh: '暴发户金坨 10M',
      nextNameEn: 'Bling Gold 10M',
      color: '#C07436',
      bg: 'rgba(192, 116, 54, 0.20)',
      barBackground: '#C07436',
      fx: '💧',
      progressPct: clamp(((m - 1) / 9) * 100, 4, 100),
    }
  }
  if (m < 50) {
    return {
      lv: 3,
      tone: 'gold',
      nameZh: 'Lv.3 暴发户金坨',
      nameEn: 'Lv.3 Bling Gold',
      descZh: '戴墨镜挂金链，千万大户含金量拉满！',
      descEn: 'Shades on, gold chain dripping — 10M+ VIP!',
      nextM: 50,
      nextNameZh: '超赛雷电坨 50M',
      nextNameEn: 'Super Saiyan 50M',
      color: '#E0A128',
      bg: 'rgba(224, 161, 40, 0.20)',
      barBackground: '#E0A128',
      fx: '💰',
      progressPct: clamp(((m - 10) / 40) * 100, 4, 100),
    }
  }
  if (m < 100) {
    return {
      lv: 4,
      tone: 'flame',
      nameZh: 'Lv.4 超赛雷电坨',
      nameEn: 'Lv.4 Super Saiyan',
      descZh: '半亿算力燃烧！金焰暴走、闪电缠身！',
      descEn: '50M+ power surge — golden aura & lightning!',
      nextM: 100,
      nextNameZh: '宇宙屎神 100M',
      nextNameEn: 'Cosmic God 100M',
      color: '#F97316',
      bg: 'rgba(249, 115, 22, 0.22)',
      barBackground: '#F97316',
      fx: '⚡',
      progressPct: clamp(((m - 50) / 50) * 100, 4, 100),
    }
  }
  return {
    lv: 5,
    tone: 'cosmic',
    nameZh: 'Lv.5 亿级宇宙屎神',
    nameEn: 'Lv.5 Cosmic Emperor',
    descZh: '突破 100M 登基封神！披风环绕宇宙！',
    descEn: '100M+ ascended emperor of the cosmos!',
    nextM: null,
    nextNameZh: null,
    nextNameEn: null,
    color: '#A855F7',
    bg: 'rgba(168, 85, 247, 0.22)',
    barBackground: 'linear-gradient(90deg, #A855F7, #EC4899, #F59E0B)',
    fx: '✦',
    progressPct: 100,
  }
}

function paletteForTone(tone: PoopTone): readonly [string, string] {
  if (tone === 'baby') return [C.poopBaby, C.poopBabyShade]
  if (tone === 'gold') return [C.poopGold, C.poopGoldShade]
  if (tone === 'flame') return [C.poopFlame, C.poopFlameShade]
  if (tone === 'cosmic') return [C.poopCosmic, C.poopCosmicShade]
  return [C.poopMain, C.poopShade]
}

function drawPoopBase(ctx: CanvasRenderingContext2D, tone: PoopTone): void {
  const paths = getPoopPaths()
  if (paths === null) return
  const [m, s] = paletteForTone(tone)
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

function drawBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ro: number,
  ri: number,
  rot: number,
  col1: string = C.burstYellow,
  col2: string = C.burstCoral,
): void {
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
  poly(12, ro, ri, col1, C.ink)
  poly(10, ro * 0.65, ri * 0.58, col2, null)
  ctx.restore()
}

function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.fillStyle = C.gold
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 3.6
  ctx.beginPath()
  ctx.moveTo(-15, 4)
  ctx.lineTo(-17, -13)
  ctx.lineTo(-6, -4)
  ctx.lineTo(0, -17)
  ctx.lineTo(6, -4)
  ctx.lineTo(17, -13)
  ctx.lineTo(15, 4)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#EF4444'
  ctx.beginPath()
  ctx.arc(0, -2, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawDockMiniFrame(
  ctx: CanvasRenderingContext2D,
  tier: TokenEvolutionTier,
  t: number,
  pulseAgeSec: number,
): void {
  const w = 48
  const h = 48
  ctx.clearRect(0, 0, w, h)
  const popBoost = pulseAgeSec >= 0 && pulseAgeSec < 0.65
    ? Math.sin((pulseAgeSec / 0.65) * Math.PI) * 0.14
    : 0
  const bob = Math.sin(t * (tier.lv >= 4 ? 8 : 4)) * (tier.lv >= 4 ? 2.2 : 1.5)
  const shakeX = tier.lv === 4 ? Math.sin(t * 32) * 1.4 : 0

  if (tier.lv >= 4) {
    ctx.save()
    ctx.fillStyle = tier.lv === 5 ? '#A855F7' : '#FFE14A'
    ctx.globalAlpha = 0.25 + Math.sin(t * 10) * 0.15
    ctx.beginPath()
    ctx.arc(w / 2, h / 2 + 2, w * 0.44, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  ctx.save()
  ctx.translate(w / 2 + shakeX, h - 6 - Math.max(0, bob))
  ctx.rotate(tier.lv === 3 ? Math.sin(t * 4.5) * 0.12 : 0)
  ctx.scale(0.36 + popBoost, 0.36 - popBoost * 0.4)
  drawPoopBase(ctx, tier.tone)
  if (tier.lv === 1) {
    ctx.fillStyle = C.leaf
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.ellipse(-7, -86, 11, 6, -0.4, 0, Math.PI * 2)
    ctx.ellipse(7, -85, 10, 5.5, 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  } else if (tier.lv === 2) {
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(-24, -44, 48, 9, 3)
    ctx.fill()
    ctx.stroke()
  } else if (tier.lv === 3) {
    ctx.fillStyle = '#111827'
    ctx.fillRect(-23, -38, 20, 11)
    ctx.fillRect(3, -38, 20, 11)
  } else if (tier.lv === 5) {
    drawCrown(ctx, 4, -84, 0.12)
  }
  ctx.restore()

  if (pulseAgeSec >= 0 && pulseAgeSec < 0.78) {
    const p = pulseAgeSec / 0.78
    ctx.save()
    ctx.globalAlpha = 1 - p
    ctx.font = 'bold 14px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = tier.color
    ctx.fillText(tier.fx, w * 0.78, h * 0.42 - p * 14)
    ctx.restore()
  }
}

function drawEvolutionStageFrame(
  ctx: CanvasRenderingContext2D,
  lv: TokenEvolutionTier['lv'],
  t: number,
  openAgeSec: number,
): void {
  ctx.clearRect(0, 0, 264, 184)
  const intro = clamp(openAgeSec / 0.42, 0, 1)

  if (lv === 1) {
    // Lv.1 (<1M): Baby Sprout Poop bouncing happily out of a cracked eggshell nest
    const hop = Math.abs(Math.sin(t * 4.2)) * 10
    const sq = 1 + Math.sin(t * 8.4) * 0.06
    const pop = easeOutBack(intro, 1.8)
    ctx.save()
    ctx.fillStyle = '#000000'
    ctx.globalAlpha = 0.14
    ctx.beginPath()
    ctx.ellipse(132, 162, 54 * (1 - hop * 0.015), 8, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.translate(132, 152 - hop)
    ctx.scale(1.16 * pop * sq, 1.16 * pop / sq)
    drawPoopBase(ctx, 'baby')
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.arc(-11, -30, 7.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(11, -30, 7.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(-10, -29.5, 4.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(12, -29.5, 4.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.arc(-12, -31.5, 1.7, 0, Math.PI * 2)
    ctx.arc(10, -31.5, 1.7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = C.cheek
    ctx.beginPath()
    ctx.ellipse(-19, -22, 4.5, 2.6, 0, 0, Math.PI * 2)
    ctx.ellipse(19, -22, 4.5, 2.6, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(-6, -21)
    ctx.quadraticCurveTo(-3, -17, 0, -21)
    ctx.quadraticCurveTo(3, -17, 6, -21)
    ctx.stroke()
    ctx.save()
    ctx.translate(6, -78)
    ctx.rotate(Math.sin(t * 5) * 0.18)
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.moveTo(0, 2)
    ctx.quadraticCurveTo(2, -10, 0, -16)
    ctx.stroke()
    ctx.fillStyle = C.leaf
    ctx.beginPath()
    ctx.ellipse(-8, -17, 9, 5, -0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(8, -16, 8, 4.5, 0.45, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
    ctx.restore()

    ctx.save()
    ctx.translate(132, 158)
    ctx.scale(pop, pop)
    ctx.fillStyle = '#FFFBEB'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 3.6
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(-48, -16)
    ctx.lineTo(-34, -28)
    ctx.lineTo(-20, -14)
    ctx.lineTo(-4, -27)
    ctx.lineTo(14, -13)
    ctx.lineTo(30, -27)
    ctx.lineTo(48, -16)
    ctx.quadraticCurveTo(44, 12, 0, 12)
    ctx.quadraticCurveTo(-44, 12, -48, -16)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.restore()

    ctx.save()
    ctx.fillStyle = C.leaf
    ctx.font = 'bold 20px sans-serif'
    ctx.fillText('♪', 184 + Math.sin(t * 3) * 4, 62 - Math.abs(Math.sin(t * 4.2)) * 8)
    ctx.restore()
    return
  }

  if (lv === 2) {
    // Lv.2 (1M-10M): Sweating Coffee Worker Poop with headband & mug
    const slideX = (1 - easeOutBack(intro, 1.3)) * -90
    const lean = Math.sin(t * 5.2) * 0.06
    ctx.save()
    ctx.fillStyle = '#000000'
    ctx.globalAlpha = 0.14
    ctx.beginPath()
    ctx.ellipse(132 + slideX, 162, 62, 8, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.strokeStyle = C.stink
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    for (const ox of [-22, 18]) {
      const ph = t * 5 + ox
      const x0 = 132 + slideX + ox
      ctx.beginPath()
      ctx.moveTo(x0, 54)
      ctx.bezierCurveTo(x0 + Math.sin(ph) * 6, 40, x0 - Math.sin(ph) * 6, 28, x0, 18)
      ctx.stroke()
    }
    ctx.restore()

    ctx.save()
    ctx.translate(132 + slideX, 158)
    ctx.rotate(lean)
    ctx.scale(1.24, 1.24)
    drawPoopBase(ctx, 'brown')
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.roundRect(-24, -44, 48, 8, 3)
    ctx.fill()
    ctx.stroke()
    const tailW = Math.sin(t * 10) * 4
    ctx.beginPath()
    ctx.moveTo(23, -41)
    ctx.lineTo(38, -46 + tailW)
    ctx.lineTo(35, -37 + tailW)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-20, -34, 16, 12, 3)
    ctx.roundRect(4, -34, 16, 12, 3)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-4, -29)
    ctx.lineTo(4, -29)
    ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath()
    ctx.arc(-9, -28, 2.8, 0, Math.PI * 2)
    ctx.arc(15, -28, 2.8, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(-7, -15)
    ctx.lineTo(8, -17)
    ctx.stroke()
    ctx.save()
    ctx.translate(34, -18 + Math.sin(t * 7) * 2.5)
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-9, -10, 18, 20, 4)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(9, 0, 5.5, -Math.PI / 2, Math.PI / 2)
    ctx.stroke()
    ctx.fillStyle = '#6F4E37'
    ctx.fillRect(-6, -7, 12, 5)
    ctx.restore()
    ctx.fillStyle = C.spout
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(-28, -50)
    ctx.quadraticCurveTo(-23, -42, -28, -39)
    ctx.quadraticCurveTo(-33, -42, -28, -50)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
    return
  }

  if (lv === 3) {
    // Lv.3 (10M-50M): Bling Rich Gold Poop — sliding shades, $$ chain & coin rain
    const dropY = (1 - easeOutBack(intro, 1.5)) * -64
    const sway = Math.sin(t * 4.8) * 0.11
    const bounce = Math.abs(Math.sin(t * 4.8)) * 7
    if (intro < 0.85) drawBurst(ctx, 132, 102, 68 * (1 - intro * 0.2), 40, t * 2)

    for (let i = 0; i < 5; i++) {
      const cp = (t * 0.85 + i * 0.21) % 1
      const cx = 36 + i * 48 + Math.sin(t * 3 + i) * 6
      const cy = lerp(12, 168, cp)
      ctx.save()
      ctx.globalAlpha = 1 - Math.abs(cp - 0.5) * 1.8
      ctx.fillStyle = C.gold
      ctx.strokeStyle = C.ink
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.ellipse(cx, cy, 9, 9 * (0.55 + Math.abs(Math.cos(t * 5 + i)) * 0.45), 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.fillStyle = '#000000'
    ctx.globalAlpha = 0.15
    ctx.beginPath()
    ctx.ellipse(132, 164, 58, 8, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.translate(132, 158 + dropY - bounce)
    ctx.rotate(sway)
    ctx.scale(1.30, 1.30)
    drawPoopBase(ctx, 'gold')
    const shadeDrop = (1 - easeOutCubic(clamp((openAgeSec - 0.14) / 0.24, 0, 1))) * -34
    ctx.save()
    ctx.translate(0, shadeDrop)
    ctx.fillStyle = '#111827'
    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.roundRect(-24, -38, 21, 12, 2)
    ctx.roundRect(3, -38, 21, 12, 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-3, -33)
    ctx.lineTo(3, -33)
    ctx.stroke()
    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.moveTo(-18, -36)
    ctx.lineTo(-12, -28)
    ctx.moveTo(9, -36)
    ctx.lineTo(15, -28)
    ctx.stroke()
    ctx.restore()
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.moveTo(-10, -21)
    ctx.quadraticCurveTo(2, -14, 14, -22)
    ctx.stroke()
    ctx.strokeStyle = C.gold
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(0, -18, 17, 0.18 * Math.PI, 0.82 * Math.PI)
    ctx.stroke()
    ctx.fillStyle = C.gold
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.arc(0, -4, 9.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = C.ink
    ctx.font = '900 12px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('$', 0, -3.5)
    ctx.restore()
    return
  }

  if (lv === 4) {
    // Lv.4 (50M-100M): Super Saiyan Flame Poop — golden spiky aura, lightning & rising pebbles
    const shakeX = Math.sin(t * 48) * (intro < 0.5 ? 6 : 2.6)
    const floatY = Math.sin(t * 7) * 5
    ctx.save()
    ctx.translate(132 + shakeX, 110 + floatY)
    const auraPulse = 1 + Math.sin(t * 18) * 0.08
    ctx.scale(auraPulse, auraPulse)
    drawBurst(ctx, 0, 0, 74, 46, Math.sin(t * 14) * 0.12, '#FFE14A', '#FF7A2F')
    ctx.restore()

    for (let r = 0; r < 4; r++) {
      const rp = (t * 1.1 + r * 0.25) % 1
      const rx = 44 + r * 58 + Math.sin(t * 4 + r) * 5
      const ry = lerp(162, 42, rp)
      ctx.save()
      ctx.globalAlpha = 1 - rp
      ctx.fillStyle = '#94A3B8'
      ctx.strokeStyle = C.ink
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.roundRect(rx - 6, ry - 4, 12, 8, 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.translate(132 + shakeX, 152 + floatY)
    const pop = easeOutBack(intro, 1.8)
    ctx.scale(1.30 * pop, 1.30 * pop)
    drawPoopBase(ctx, 'flame')
    ctx.fillStyle = '#FFFDE7'
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.moveTo(-21, -36)
    ctx.lineTo(-4, -30)
    ctx.lineTo(-19, -24)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(21, -36)
    ctx.lineTo(4, -30)
    ctx.lineTo(19, -24)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#3B1218'
    ctx.strokeStyle = C.poopInk
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.ellipse(0, -14, 10, 7.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(-7, -20, 14, 4)
    ctx.restore()

    ctx.save()
    ctx.strokeStyle = '#38BDF8'
    ctx.lineWidth = 3.5
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const bolts: readonly (readonly [number, number])[][] = [
      [[44, 52], [58, 70], [48, 76], [64, 98]],
      [[218, 44], [202, 66], [212, 72], [194, 94]],
    ]
    bolts.forEach((pts, idx) => {
      if (Math.sin(t * 24 + idx * 3) > -0.2) {
        ctx.beginPath()
        pts.forEach(([x, y], j) => {
          if (j === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.stroke()
      }
    })
    ctx.restore()
    return
  }

  // Lv.5 (100M+): Cosmic Emperor Poop — heavenly spotlight, cape, Saturn ring, crown & starry eyes
  const floatY = Math.sin(t * 3.4) * 7
  const descend = (1 - easeOutCubic(intro)) * -50
  ctx.save()
  const grad = ctx.createLinearGradient(132, 0, 132, 174)
  grad.addColorStop(0, 'rgba(255, 225, 74, 0.36)')
  grad.addColorStop(1, 'rgba(255, 225, 74, 0.0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.moveTo(90, 0)
  ctx.lineTo(174, 0)
  ctx.lineTo(228, 176)
  ctx.lineTo(36, 176)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(132, 108 + floatY + descend)
  ctx.rotate(-0.18)
  ctx.strokeStyle = '#38BDF8'
  ctx.lineWidth = 4.5
  ctx.beginPath()
  ctx.ellipse(0, 0, 86, 22, 0, Math.PI, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.translate(132, 148 + floatY + descend)
  const wave = Math.sin(t * 7) * 7
  ctx.fillStyle = C.cape
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 3.8
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(-26, -34)
  ctx.quadraticCurveTo(-68, -10 + wave, -62, 14 + wave)
  ctx.quadraticCurveTo(0, 6 - wave * 0.4, 62, 14 - wave)
  ctx.quadraticCurveTo(68, -10 - wave, 26, -34)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.translate(132, 150 + floatY + descend)
  ctx.scale(1.22, 1.22)
  drawPoopBase(ctx, 'cosmic')
  ctx.fillStyle = C.gold
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 2.4
  for (const ex of [-12, 12]) {
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 1.5
      const r = i % 2 === 0 ? 7.5 : 3.2
      if (i === 0) ctx.moveTo(ex + Math.cos(a) * r, -30 + Math.sin(a) * r)
      else ctx.lineTo(ex + Math.cos(a) * r, -30 + Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.arc(0, -21, 7.5, 0.12 * Math.PI, 0.88 * Math.PI)
  ctx.stroke()
  drawCrown(ctx, 4, -82, 0.1 + Math.sin(t * 5) * 0.07)
  ctx.restore()

  ctx.save()
  ctx.translate(132, 108 + floatY + descend)
  ctx.rotate(-0.18)
  ctx.strokeStyle = '#F472B6'
  ctx.lineWidth = 4.5
  ctx.beginPath()
  ctx.ellipse(0, 0, 86, 22, 0, 0, Math.PI)
  ctx.stroke()
  ctx.restore()

  const starCols = ['#FFE14A', '#38BDF8', '#F472B6', '#4ADE80'] as const
  for (let s = 0; s < 4; s++) {
    const ang = t * 2.2 + s * 1.57
    const sx = 132 + Math.cos(ang) * 96
    const sy = 96 + Math.sin(ang) * 44
    ctx.fillStyle = starCols[s] ?? C.gold
    ctx.font = 'bold 16px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('✦', sx, sy)
  }
}

/** Always-on bottom composer dock icon: morphs across 5 evolution stages and pops on token jumps. */
export const DeepshitTokenDockIcon = memo(function DeepshitTokenDockIcon({ totalTokens }: { readonly totalTokens: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const prevTokensRef = useRef(totalTokens)
  const pulseAtRef = useRef(-9999)
  const tier = tokenEvolutionTier(totalTokens)

  useEffect(() => {
    if (totalTokens > prevTokensRef.current) {
      pulseAtRef.current = performance.now()
    }
    prevTokensRef.current = totalTokens
  }, [totalTokens])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    if (prefersReducedMotion()) {
      drawDockMiniFrame(ctx, tier, 0, -1)
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawDockMiniFrame(ctx, tier, now / 1000, (now - pulseAtRef.current) / 1000)
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [tier])

  return (
    <canvas
      ref={canvasRef}
      width={48}
      height={48}
      className={css.dockIcon}
      data-deepshit-token-icon={tier.lv}
      aria-hidden="true"
    />
  )
})

const ROADMAP_ICONS = ['🌱', '☕', '💰', '⚡', '👑'] as const

/** Compact 5-stage evolution character stage rendered at the top of the Token Usage dialog. */
export const DeepshitTokenStage = memo(function DeepshitTokenStage({
  totalTokens,
  isZh,
}: {
  readonly totalTokens: number
  readonly isZh: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const openAtRef = useRef(performance.now())
  const tier = tokenEvolutionTier(totalTokens)
  const lastLvRef = useRef(tier.lv)

  useEffect(() => {
    if (tier.lv !== lastLvRef.current) {
      lastLvRef.current = tier.lv
      openAtRef.current = performance.now()
    }
  }, [tier.lv])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    if (prefersReducedMotion()) {
      drawEvolutionStageFrame(ctx, tier.lv, 0.8, 1)
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawEvolutionStageFrame(ctx, tier.lv, now / 1000, Math.max(0, (now - openAtRef.current) / 1000))
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [tier.lv])

  const nextLabel = tier.nextM === null
    ? (isZh ? `宇宙封神 · 累计 ${(totalTokens / 1_000_000).toFixed(1)}M tok ∞` : `Ascended · ${(totalTokens / 1_000_000).toFixed(1)}M tok ∞`)
    : (isZh
      ? `距「${tier.nextNameZh}」还差 ${formatCompactMillions(Math.max(0, tier.nextM * 1_000_000 - totalTokens))}`
      : `${formatCompactMillions(Math.max(0, tier.nextM * 1_000_000 - totalTokens))} to ${tier.nextNameEn}`)

  return (
    <div className={css.stageCard} data-deepshit-token-stage={tier.lv}>
      <canvas ref={canvasRef} width={264} height={184} className={css.stageCanvas} aria-hidden="true" />
      <div className={css.stageMeta}>
        <span className={css.rankBadge} style={{ background: tier.bg, color: tier.color }}>
          {isZh ? tier.nameZh : tier.nameEn}
        </span>
        <span className={css.flavor}>{isZh ? tier.descZh : tier.descEn}</span>
        <div className={css.roadmap} aria-hidden="true">
          {ROADMAP_ICONS.map((glyph, idx) => (
            <span key={glyph} className={css.stepDot} data-current={idx + 1 === tier.lv ? 'true' : undefined}>
              {glyph}
            </span>
          ))}
        </div>
        <div className={css.progressWrap}>
          <div className={css.progressTrack} aria-hidden="true">
            <div
              className={css.progressFill}
              style={{ width: `${tier.progressPct.toFixed(1)}%`, background: tier.barBackground }}
            />
          </div>
          <span className={css.progressLabel}>{nextLabel}</span>
        </div>
      </div>
    </div>
  )
})

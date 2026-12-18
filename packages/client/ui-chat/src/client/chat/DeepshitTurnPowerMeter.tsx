/**
 * Per-turn DeepShit power-plant meter:
 * - Pill trigger icon: continuous live heartbeat waveform scaled smoothly by fractional turn intensity [0.05..5.0].
 * - Popover stage: continuous hamster-wheel generator escalating across 5 tiers from nightlight stroll to city blackout.
 */
import { memo, useEffect, useRef } from 'react'
import { DEFAULT_TURN_TOKEN_GOAL, TURN_TOKEN_GOAL_MIN } from '../../chat-settings.ts'
import type { TurnTokenUsage } from '../contract/chat-nodes.ts'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { formatTokens } from './token-format.ts'
import {
  CARTOON_INK,
  POOP_INK,
  clamp,
  drawComicBurst,
  drawPoopShape,
  lerp,
  prefersReducedMotion,
} from './deepshit-poop-canvas.ts'
import css from './DeepshitTurnPowerMeter.module.css'

/** Five escalating single-turn burn levels mapped from continuous intensity. */
export type TurnPowerLevel = 1 | 2 | 3 | 4 | 5

/** Continuous ambient tremble band applied to the pill button on heavy turns. */
export type TurnTrembleLevel = 'none' | 'med' | 'high'

/** Computed intensity, tier styling, and display metrics for one completed Turn's token total. */
export interface TurnPowerReading {
  readonly lv: TurnPowerLevel
  readonly score: number
  readonly fg: string
  readonly textFg: string
  readonly bg: string
  readonly bar: string
  readonly tremble: TurnTrembleLevel
  readonly blackout: boolean
  readonly kwh: string
}

type RunnerMood = 'whistle' | 'happy' | 'strain' | 'panic' | 'boss'
type RunnerTone = 'light' | 'normal' | 'hot' | 'meteor'

interface TurnTierPalette {
  readonly lv: TurnPowerLevel
  readonly fg: string
  readonly textFg: string
  readonly bg: string
  readonly bar: string
}

const PALETTES = [
  { lv: 1, fg: '#4ADE80', textFg: 'light-dark(#15803d, #4ade80)', bg: 'rgba(74, 222, 128, 0.16)', bar: '#4ADE80' },
  { lv: 2, fg: '#60A5FA', textFg: 'light-dark(#1d4ed8, #60a5fa)', bg: 'rgba(96, 165, 250, 0.16)', bar: '#60A5FA' },
  { lv: 3, fg: '#F59E0B', textFg: 'light-dark(#b45309, #f59e0b)', bg: 'rgba(245, 158, 11, 0.18)', bar: '#F59E0B' },
  { lv: 4, fg: '#F97316', textFg: 'light-dark(#c2410c, #f97316)', bg: 'rgba(249, 115, 22, 0.20)', bar: '#F97316' },
  { lv: 5, fg: '#EF4444', textFg: 'light-dark(#b91c1c, #ef4444)', bg: 'rgba(239, 68, 68, 0.22)', bar: '#EF4444' },
] as const satisfies readonly TurnTierPalette[]

/** Piecewise logarithmic band edges as ratios of the configured single-turn maximum (`5.0`). */
const BAND_EDGE_RATIOS = [0.00005, 0.0015, 0.01, 0.05, 0.2, 1] as const

const POOP_COLORS: Record<RunnerTone, readonly [string, string]> = {
  light: ['#B4743E', '#885124'],
  normal: ['#995A2A', '#723F1A'],
  hot: ['#C64829', '#882A14'],
  meteor: ['#D9381E', '#7F1D1D'],
}

const WHEEL_RPM: Record<TurnPowerLevel, number> = { 1: 1.5, 2: 4.6, 3: 11.5, 4: 22, 5: 28 }
const METER_SEGMENTS = [0, 1, 2, 3, 4] as const
const METER_TICKS = ['0', '1', '2', '3', '4', '5'] as const
const CITY_BUILDINGS = [
  { x: 162, w: 28, h: 62 },
  { x: 194, w: 34, h: 82 },
  { x: 232, w: 26, h: 56 },
  { x: 262, w: 30, h: 72 },
] as const

function computeContinuousScore(totalTokens: number, goal: number): number {
  const safe = Math.max(1, totalTokens)
  const safeGoal = Math.max(TURN_TOKEN_GOAL_MIN, Math.round(goal))
  let previous = 0
  let bandLo = 0
  for (const [index, ratio] of BAND_EDGE_RATIOS.entries()) {
    const remaining = BAND_EDGE_RATIOS.length - 1 - index
    const edge = clamp(Math.round(safeGoal * ratio), previous + 1, safeGoal - remaining)
    if (index === 0) {
      if (safe <= edge) return 0.05
    } else if (safe <= edge) {
      return clamp((index - 1) + (Math.log(safe) - Math.log(bandLo)) / (Math.log(edge) - Math.log(bandLo)), 0.05, 5.0)
    }
    bandLo = edge
    previous = edge
  }
  return 5.0
}

function tierForScore(score: number): TurnTierPalette {
  if (score < 1) return PALETTES[0]
  if (score < 2) return PALETTES[1]
  if (score < 3) return PALETTES[2]
  if (score < 4) return PALETTES[3]
  return PALETTES[4]
}

function trembleForScore(score: number): TurnTrembleLevel {
  if (score >= 4.0) return 'high'
  if (score >= 3.0) return 'med'
  return 'none'
}

function formatKwhValue(score: number): { readonly kwh: string; readonly blackout: boolean } {
  if (score < 1) return { kwh: (0.01 + score * 0.08).toFixed(2), blackout: false }
  if (score < 2) return { kwh: (0.5 + (score - 1) * 4.2).toFixed(1), blackout: false }
  if (score < 3) return { kwh: String(Math.round(18 + (score - 2) * 95)), blackout: false }
  if (score < 4) return { kwh: Math.round(320 + (score - 3) * 2_100).toLocaleString('en-US'), blackout: false }
  return { kwh: Math.round(12_000 + (score - 4) * 88_000).toLocaleString('en-US'), blackout: true }
}

/**
 * Compute continuous single-turn intensity, tier palette, tremble state, and power reading.
 * @param totalTokens - total billed tokens recorded for one completed Turn.
 * @param goal - single-turn token maximum mapped to `5.0`; defaults to `DEFAULT_TURN_TOKEN_GOAL`.
 * @returns normalized reading shared by the trigger pill and its expanded power-plant stage.
 */
export function turnPowerReading(totalTokens: number, goal = DEFAULT_TURN_TOKEN_GOAL): TurnPowerReading {
  const score = computeContinuousScore(totalTokens, goal)
  const palette = tierForScore(score)
  const { kwh, blackout } = formatKwhValue(score)
  return {
    lv: palette.lv,
    score,
    fg: palette.fg,
    textFg: palette.textFg,
    bg: palette.bg,
    bar: palette.bar,
    tremble: trembleForScore(score),
    blackout,
    kwh,
  }
}

function drawRunnerPoop(ctx: CanvasRenderingContext2D, tone: RunnerTone): void {
  const [mainColor, shadeColor] = POOP_COLORS[tone]
  drawPoopShape(ctx, mainColor, shadeColor)
}

function drawRunnerFace(ctx: CanvasRenderingContext2D, mood: RunnerMood, t: number): void {
  if (mood === 'whistle') {
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(-10, -30, 5.8, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(10, -30, 5.8, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = POOP_INK
    const glance = Math.sin(t * 2.5) * 1.8
    ctx.beginPath()
    ctx.arc(-9 + glance, -30, 2.8, 0, Math.PI * 2)
    ctx.arc(11 + glance, -30, 2.8, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FF8DA3'
    ctx.beginPath()
    ctx.ellipse(-17, -22, 4, 2.3, 0, 0, Math.PI * 2)
    ctx.ellipse(17, -22, 4, 2.3, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3B1218'
    ctx.beginPath()
    ctx.arc(2, -19, 3.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    return
  }

  if (mood === 'happy') {
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.arc(-10.5, -30, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(10.5, -30, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = POOP_INK
    ctx.beginPath()
    ctx.arc(-9.5, -30, 3, 0, Math.PI * 2)
    ctx.arc(11.5, -30, 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FF8DA3'
    ctx.beginPath()
    ctx.ellipse(-18, -22, 4, 2.3, 0, 0, Math.PI * 2)
    ctx.ellipse(18, -22, 4, 2.3, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(-6, -21)
    ctx.quadraticCurveTo(0, -15, 6, -21)
    ctx.stroke()
    return
  }

  if (mood === 'strain') {
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 4.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(-17, -35)
    ctx.lineTo(-7, -29)
    ctx.lineTo(-17, -23)
    ctx.moveTo(17, -35)
    ctx.lineTo(7, -29)
    ctx.lineTo(17, -23)
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.roundRect(-13, -19, 26, 9, 4)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-12, -14.5)
    ctx.lineTo(12, -14.5)
    ctx.moveTo(-4, -19)
    ctx.lineTo(-4, -10)
    ctx.moveTo(4, -19)
    ctx.lineTo(4, -10)
    ctx.stroke()
    return
  }

  if (mood === 'panic') {
    const jx = Math.sin(t * 42) * 1.6
    const jy = Math.cos(t * 36) * 1.1
    ctx.fillStyle = '#FFFFFF'
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.ellipse(-11.5, -30, 7.6, 8.6, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(11.5, -30, 7.6, 8.6, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = POOP_INK
    ctx.beginPath()
    ctx.arc(-11.5 + jx, -30 + jy, 2.2, 0, Math.PI * 2)
    ctx.arc(11.5 - jx, -30 - jy, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.moveTo(-20, -39)
    ctx.lineTo(-7, -43)
    ctx.moveTo(20, -39)
    ctx.lineTo(7, -43)
    ctx.stroke()
    ctx.fillStyle = '#3B1218'
    ctx.beginPath()
    ctx.moveTo(-11, -15)
    ctx.quadraticCurveTo(-5, -20 + Math.sin(t * 44) * 2, 0, -15)
    ctx.quadraticCurveTo(5, -10 - Math.sin(t * 44) * 2, 11, -15)
    ctx.quadraticCurveTo(0, -8, -11, -15)
    ctx.fill()
    ctx.stroke()
    return
  }

  const j = Math.sin(t * 40) * 1.6
  ctx.fillStyle = '#FFFDE7'
  ctx.strokeStyle = POOP_INK
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.ellipse(-11.5, -31, 7.4, 8.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(11.5, -31, 7.4, 8.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = POOP_INK
  ctx.beginPath()
  ctx.arc(-11.5 + j, -31, 2.4, 0, Math.PI * 2)
  ctx.arc(11.5 - j, -31, 2.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#3B1218'
  ctx.beginPath()
  ctx.ellipse(0, -15, 10.5, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(-6.5, -20.5, 13, 3.8)
}

function drawSweatDrop(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, scale: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.scale(scale, scale)
  ctx.fillStyle = '#74C5FF'
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(0, -9)
  ctx.quadraticCurveTo(7, 1, 0, 7)
  ctx.quadraticCurveTo(-7, 1, 0, -9)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

function drawSmokeCurles(ctx: CanvasRenderingContext2D, x: number, y: number, count: number, t: number, color: string): void {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 3.4
  ctx.lineCap = 'round'
  for (let i = 0; i < count; i++) {
    const ox = (i - (count - 1) / 2) * 24
    const ph = t * 5.2 + i * 1.9
    const bx = x + ox
    ctx.beginPath()
    ctx.moveTo(bx, y)
    ctx.bezierCurveTo(bx + Math.sin(ph) * 6, y - 10, bx - Math.sin(ph) * 6, y - 20, bx + Math.sin(ph) * 3, y - 28)
    ctx.stroke()
  }
  ctx.restore()
}

function drawFlyingBills(ctx: CanvasRenderingContext2D, cx: number, cy: number, count: number, t: number): void {
  for (let i = 0; i < count; i++) {
    const p = (t * 0.95 + i * 0.31) % 1
    const dir = i % 2 === 0 ? 1 : -1
    const bx = cx + dir * (28 + p * 82) + Math.sin(t * 7 + i) * 6
    const by = cy - p * 84 + Math.pow(p, 2) * 26
    const rot = dir * (0.4 + p * 1.4) + Math.sin(t * 9 + i) * 0.3
    ctx.save()
    ctx.globalAlpha = clamp(1.1 - p * 1.15, 0, 1)
    ctx.translate(bx, by)
    ctx.rotate(rot)
    ctx.fillStyle = '#4ADE80'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.roundRect(-12, -7, 24, 14, 3)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#14532D'
    ctx.font = 'bold 10px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('$', 0, 0.5)
    ctx.restore()
  }
}

function drawLightningBolt(
  ctx: CanvasRenderingContext2D,
  pts: readonly (readonly [number, number])[],
  color: string,
  width: number,
): void {
  ctx.save()
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = width + 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  pts.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
  ctx.restore()
}

function drawEcoCornerBadge(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-0.12 + Math.sin(t * 3) * 0.06)
  ctx.fillStyle = 'rgba(74, 222, 128, 0.22)'
  ctx.strokeStyle = '#4ADE80'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(0, 0, 14, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#4ADE80'
  ctx.font = 'bold 13px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('♻', 0, 1)
  ctx.restore()
}

function tremorAmplitude(lv: TurnPowerLevel, score: number): number {
  if (lv < 3) return 0
  let base = 1.3
  if (lv === 4) base = 2.8
  else if (lv === 5) base = 4.2
  return base * (0.75 + (score % 1) * 0.35)
}

function runnerCycleSpeed(lv: TurnPowerLevel): number {
  if (lv === 1) return 5
  if (lv === 2) return 12
  if (lv === 3) return 22
  return 34
}

function runnerMoodForLevel(lv: TurnPowerLevel): RunnerMood {
  if (lv === 1) return 'whistle'
  if (lv === 2) return 'happy'
  if (lv === 3) return 'strain'
  return 'panic'
}

function runnerToneForLevel(lv: TurnPowerLevel): RunnerTone {
  if (lv === 1) return 'light'
  if (lv === 4) return 'hot'
  return 'normal'
}

function drawBlackoutScene(
  ctx: CanvasRenderingContext2D,
  t: number,
  blackoutLabel: string,
  isRecycled: boolean,
): void {
  drawComicBurst(ctx, 118, 108, 80 + Math.sin(t * 16) * 6, 48, t * 1.4, '#FFE14A', '#38BDF8')

  ctx.save()
  ctx.translate(118, 108)
  ctx.strokeStyle = '#38BDF8'
  ctx.lineWidth = 4
  ctx.setLineDash([16, 10])
  ctx.rotate(t * 9)
  ctx.beginPath()
  ctx.arc(0, 0, 62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.rotate(-t * 16)
  ctx.strokeStyle = '#FFE14A'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, 48, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()

  ctx.save()
  ctx.translate(118 + Math.sin(t * 48) * 2.5, 146 + Math.sin(t * 14) * 5)
  ctx.rotate(Math.sin(t * 28) * 0.14)
  ctx.scale(1.16, 1.14)
  drawRunnerPoop(ctx, 'meteor')
  drawRunnerFace(ctx, 'boss', t)
  ctx.restore()

  if (Math.sin(t * 28) > -0.35) {
    drawLightningBolt(ctx, [[174, 96], [202, 114], [192, 128], [228, 152]], '#38BDF8', 3.6)
  }
  if (Math.cos(t * 24) > -0.35) {
    drawLightningBolt(ctx, [[56, 72], [32, 92], [44, 108], [20, 134]], '#FFE14A', 3.4)
  }

  ctx.save()
  const flickerOn = Math.sin(t * 23) > 0.65
  CITY_BUILDINGS.forEach((b, bi) => {
    ctx.fillStyle = '#1E293B'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 2.8
    ctx.beginPath()
    ctx.roundRect(b.x, 222 - b.h, b.w, b.h, 3)
    ctx.fill()
    ctx.stroke()
    for (let wy = 222 - b.h + 10; wy < 212; wy += 12) {
      for (let wx = b.x + 6; wx < b.x + b.w - 8; wx += 10) {
        const lit = flickerOn && ((bi + wy) % 3 === 0)
        ctx.fillStyle = lit ? '#FFE14A' : '#334155'
        ctx.fillRect(wx, wy, 5, 6)
      }
    }
  })
  drawSmokeCurles(ctx, 228, 134, 2, t, '#94A3B8')
  ctx.restore()

  ctx.save()
  const flash = 0.88 + Math.sin(t * 22) * 0.12
  ctx.translate(230, 44)
  ctx.rotate(0.08 + Math.sin(t * 32) * 0.04)
  ctx.scale(flash, flash)
  ctx.fillStyle = '#FEF2F2'
  ctx.strokeStyle = '#DC2626'
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.roundRect(-56, -17, 112, 34, 7)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#DC2626'
  ctx.font = 'bold 13.5px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(blackoutLabel, 0, 1)
  ctx.restore()

  drawFlyingBills(ctx, 132, 106, 4, t)
  if (isRecycled) drawEcoCornerBadge(ctx, 28, 28, t)
}

function drawAppliance(
  ctx: CanvasRenderingContext2D,
  lv: TurnPowerLevel,
  t: number,
  overloadLabel: string,
): void {
  const ax = 242
  if (lv === 1) {
    const glow = 0.25 + Math.sin(t * 4) * 0.1
    ctx.save()
    ctx.fillStyle = `rgba(255, 225, 74, ${glow})`
    ctx.beginPath()
    ctx.arc(ax, 128, 34, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#94A3B8'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(ax - 18, 174, 36, 28, 5)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(ax - 11, 152, 22, 22, 4)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#FEF08A'
    ctx.beginPath()
    ctx.arc(ax, 130, 22, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle = '#D97706'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(ax - 6, 146)
    ctx.lineTo(ax - 4, 132)
    ctx.lineTo(ax, 137)
    ctx.lineTo(ax + 4, 132)
    ctx.lineTo(ax + 6, 146)
    ctx.stroke()
    ctx.restore()
    return
  }

  if (lv === 2) {
    ctx.save()
    ctx.fillStyle = '#60A5FA'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(ax - 22, 186, 44, 16, 6)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(ax - 5, 154, 10, 34, 3)
    ctx.fill()
    ctx.stroke()
    ctx.translate(ax, 124)
    ctx.fillStyle = 'rgba(147, 197, 253, 0.22)'
    ctx.beginPath()
    ctx.arc(0, 0, 32, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.save()
    ctx.rotate(t * 14)
    ctx.fillStyle = '#38BDF8'
    for (let b = 0; b < 3; b++) {
      ctx.rotate((Math.PI * 2) / 3)
      ctx.beginPath()
      ctx.ellipse(0, -14, 7, 14, 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.arc(0, 0, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
    ctx.save()
    ctx.strokeStyle = '#74C5FF'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    for (let w = 0; w < 2; w++) {
      const wp = (t * 2.2 + w * 0.5) % 1
      const wy0 = 76 + w * 18
      ctx.globalAlpha = 1 - wp
      ctx.beginPath()
      ctx.moveTo(ax - 12, wy0)
      ctx.quadraticCurveTo(ax + 12, wy0 - 8, ax + 34 + wp * 16, wy0 - 4)
      ctx.stroke()
    }
    ctx.restore()
    return
  }

  if (lv === 3) {
    const jx = Math.sin(t * 42) * 2.2
    ctx.save()
    ctx.translate(ax + jx, 148)
    ctx.fillStyle = '#F59E0B'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.roundRect(-34, -44, 68, 96, 9)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.roundRect(-24, -32, 48, 28, 5)
    ctx.fill()
    ctx.stroke()
    const stripeX = ((t * 90) % 36) - 18
    ctx.fillStyle = '#EF4444'
    ctx.fillRect(stripeX - 4, -22, 8, 8)
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(-20, -18)
    ctx.lineTo(20, -18)
    ctx.stroke()
    ctx.strokeStyle = '#78350F'
    ctx.lineWidth = 3
    for (let vy = 10; vy <= 34; vy += 10) {
      ctx.beginPath()
      ctx.moveTo(-20, vy)
      ctx.lineTo(20, vy)
      ctx.stroke()
    }
    ctx.restore()
    for (let sm = 0; sm < 3; sm++) {
      const sp = (t * 1.1 + sm * 0.33) % 1
      ctx.save()
      ctx.globalAlpha = (1 - sp) * 0.8
      ctx.fillStyle = '#94A3B8'
      ctx.strokeStyle = CARTOON_INK
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(ax + Math.sin(t * 5 + sm) * 10, 96 - sp * 56, 8 + sp * 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    if (Math.sin(t * 20) > 0.2) {
      ctx.fillStyle = '#FFE14A'
      ctx.font = 'bold 16px sans-serif'
      ctx.fillText('⚡', 176, 174)
    }
    return
  }

  const jx = Math.sin(t * 54) * 3.5
  ctx.save()
  ctx.translate(ax + jx, 148)
  const sirenOn = Math.sin(t * 24) > 0
  ctx.fillStyle = sirenOn ? '#EF4444' : '#991B1B'
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 2.8
  ctx.beginPath()
  ctx.arc(0, -48, 12, Math.PI, Math.PI * 2)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  if (sirenOn) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.32)'
    ctx.beginPath()
    ctx.arc(0, -52, 26, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#FEE2E2'
  ctx.strokeStyle = '#DC2626'
  ctx.lineWidth = 3.6
  ctx.beginPath()
  ctx.roundRect(-34, -46, 68, 98, 9)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.arc(0, -14, 20, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.save()
  ctx.translate(0, -14)
  ctx.rotate(1.85 + Math.sin(t * 48) * 0.28)
  ctx.strokeStyle = '#DC2626'
  ctx.lineWidth = 3.2
  ctx.beginPath()
  ctx.moveTo(0, 4)
  ctx.lineTo(0, -15)
  ctx.stroke()
  ctx.restore()
  ctx.fillStyle = '#DC2626'
  ctx.font = 'bold 10.5px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(overloadLabel, 0, 26)
  ctx.restore()

  if (Math.sin(t * 26) > -0.25) {
    drawLightningBolt(ctx, [[162, 102], [182, 86], [190, 110], [212, 98]], '#38BDF8', 3.4)
  }
  if (Math.cos(t * 22) > 0) {
    drawLightningBolt(ctx, [[46, 62], [30, 82], [42, 94], [24, 114]], '#FFE14A', 3)
  }
  drawFlyingBills(ctx, 184, 116, 3, t)
}

function drawPowerStageFrame(
  ctx: CanvasRenderingContext2D,
  lv: TurnPowerLevel,
  score: number,
  t: number,
  isRecycled: boolean,
  overloadLabel: string,
  blackoutLabel: string,
): void {
  ctx.clearRect(0, 0, 304, 234)
  const tremor = tremorAmplitude(lv, score)
  const sx = tremor > 0 ? Math.sin(t * 54) * tremor : 0
  const sy = tremor > 0 ? Math.cos(t * 46) * tremor * 0.7 : 0

  ctx.save()
  ctx.translate(sx, sy)

  if (lv === 5) {
    drawBlackoutScene(ctx, t, blackoutLabel, isRecycled)
    ctx.restore()
    return
  }

  const wx = 104
  const wy = 114
  const wr = 62
  const wheelAngle = t * WHEEL_RPM[lv]

  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.globalAlpha = 0.18
  ctx.beginPath()
  ctx.ellipse(wx, 206, 56, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(242, 206, 36, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  let cableVib = 0
  if (lv === 4) cableVib = Math.sin(t * 44) * 5
  else if (lv === 3) cableVib = Math.sin(t * 44) * 2.5

  let cableStroke = '#475569'
  if (lv === 4) cableStroke = '#EF4444'
  else if (lv === 3) cableStroke = '#F59E0B'

  ctx.save()
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 9
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(wx + 34, 186)
  ctx.bezierCurveTo(166, 206 + cableVib, 186, 166 - cableVib, 214, 180)
  ctx.stroke()
  ctx.strokeStyle = cableStroke
  ctx.lineWidth = 4.5
  ctx.stroke()

  const ep = (t * (0.9 + lv * 0.7)) % 1
  const ex = lerp(wx + 34, 214, ep)
  const ey = 186 - Math.sin(ep * Math.PI) * 14 + cableVib * 0.5
  ctx.fillStyle = lv >= 4 ? '#38BDF8' : '#FFE14A'
  ctx.beginPath()
  ctx.arc(ex, ey, 4 + lv * 0.8, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 8
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(wx - 44, 202)
  ctx.lineTo(wx, wy)
  ctx.lineTo(wx + 44, 202)
  ctx.moveTo(wx - 50, 202)
  ctx.lineTo(wx + 50, 202)
  ctx.stroke()
  ctx.strokeStyle = '#94A3B8'
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.translate(wx, wy)
  if (lv >= 3) {
    ctx.fillStyle = lv === 4 ? 'rgba(249, 115, 22, 0.22)' : 'rgba(245, 158, 11, 0.14)'
    ctx.beginPath()
    ctx.arc(0, 0, wr + 7 + Math.sin(t * 24) * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.save()
  ctx.rotate(wheelAngle)
  ctx.strokeStyle = lv === 4 ? '#F97316' : '#CBD5E1'
  ctx.lineWidth = 3.2
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(a) * wr, Math.sin(a) * wr)
    ctx.stroke()
  }
  ctx.restore()
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 8.5
  ctx.beginPath()
  ctx.arc(0, 0, wr, 0, Math.PI * 2)
  ctx.stroke()
  let rimColor = '#E2E8F0'
  if (lv === 4) rimColor = '#FFE14A'
  else if (lv === 3) rimColor = '#F59E0B'
  ctx.strokeStyle = rimColor
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(0, 0, wr, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#475569'
  ctx.strokeStyle = CARTOON_INK
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.arc(0, 0, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  ctx.save()
  const runCycle = t * runnerCycleSpeed(lv)
  let hopHeight = 9
  if (lv === 1) hopHeight = 3
  else if (lv === 2) hopHeight = 6
  const hop = Math.abs(Math.sin(runCycle)) * hopHeight

  let gForceTilt = 0.04
  if (lv === 2) gForceTilt = 0.12
  else if (lv === 3) gForceTilt = 0.18
  else if (lv === 4) gForceTilt = -0.34 + Math.sin(t * 28) * 0.1

  const px = lv === 4 ? wx - 12 + Math.sin(t * 22) * 5 : wx + 4
  const py = wy + wr - 11 - hop - (lv === 4 ? 10 : 0)

  ctx.translate(px, py)
  ctx.rotate(gForceTilt)

  if (lv >= 3) {
    ctx.save()
    ctx.strokeStyle = lv === 4 ? '#FFE14A' : '#F8FAFC'
    ctx.lineWidth = 3.6
    ctx.beginPath()
    ctx.ellipse(-8, 2, 14, 7, t * 24, 0, Math.PI * 1.6)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(8, 2, 14, 7, -t * 26, 0, Math.PI * 1.6)
    ctx.stroke()
    ctx.restore()
  } else {
    const stride = Math.sin(runCycle) * 11
    ctx.strokeStyle = POOP_INK
    ctx.lineWidth = 4.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-8, -4)
    ctx.lineTo(-8 + stride, 7)
    ctx.moveTo(8, -4)
    ctx.lineTo(8 - stride, 7)
    ctx.stroke()
  }

  const bodyScale = lv === 1 ? 0.72 : 0.84
  ctx.scale(bodyScale, bodyScale)
  drawRunnerPoop(ctx, runnerToneForLevel(lv))
  if (lv === 2 || lv === 3) {
    ctx.fillStyle = lv === 3 ? '#EF4444' : '#FFFFFF'
    ctx.strokeStyle = CARTOON_INK
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-24, -44, 48, 8, 3)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-24, -41)
    ctx.lineTo(-42, -46 + Math.sin(t * 20) * 6)
    ctx.lineTo(-38, -36 + Math.sin(t * 20) * 6)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  drawRunnerFace(ctx, runnerMoodForLevel(lv), t)
  ctx.restore()

  if (lv === 1) {
    ctx.fillStyle = '#4ADE80'
    ctx.font = 'bold 17px sans-serif'
    ctx.fillText('♪', wx + 36 + Math.sin(t * 3) * 4, wy - 28 - Math.abs(Math.sin(t * 3)) * 8)
  } else {
    const dropP = (t * (1.2 + lv * 0.5)) % 1
    drawSweatDrop(ctx, wx - 28 - dropP * 24, wy + 6 - Math.sin(dropP * Math.PI) * 20, -0.6, 0.78)
    if (lv >= 3) {
      const p2 = (dropP + 0.5) % 1
      drawSweatDrop(ctx, wx - 36 - p2 * 26, wy - 12 - Math.sin(p2 * Math.PI) * 18, -0.8, 0.7)
    }
  }

  drawAppliance(ctx, lv, t, overloadLabel)
  if (isRecycled) drawEcoCornerBadge(ctx, 28, 28, t)
  ctx.restore()
}

function drawHeartbeatWaveFrame(
  ctx: CanvasRenderingContext2D,
  score: number,
  color: string,
  t: number,
): void {
  ctx.clearRect(0, 0, 44, 44)
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 3.2
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const amp = 2.8 + (score / 5) * 14
  const freq = 0.25 + score * 0.08
  const speed = 4 + score * 4
  ctx.beginPath()
  for (let x = 3; x <= 41; x += 2.5) {
    const env = Math.sin(((x - 3) / 38) * Math.PI)
    const wy = 22 + Math.sin(x * freq - t * speed) * amp * env
    if (x === 3) ctx.moveTo(x, wy)
    else ctx.lineTo(x, wy)
  }
  ctx.stroke()
  ctx.restore()
}

/**
 * Pure scrolling heartbeat waveform icon seated inside the completed-Turn usage pill.
 * @param props - continuous turn intensity reading driving wave amplitude, frequency, and color.
 * @returns decorative canvas element carrying `data-deepshit-turn-icon`.
 */
export const DeepshitTurnWaveIcon = memo(function DeepshitTurnWaveIcon({ reading }: {
  readonly reading: TurnPowerReading
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    if (prefersReducedMotion()) {
      drawHeartbeatWaveFrame(ctx, reading.score, reading.fg, 0.6)
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawHeartbeatWaveFrame(ctx, reading.score, reading.fg, now / 1000)
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [reading.score, reading.fg])

  return (
    <canvas
      ref={canvasRef}
      width={44}
      height={44}
      className={css.waveIcon}
      data-deepshit-turn-icon={reading.lv}
      aria-hidden="true"
    />
  )
})

/**
 * Continuous Shit-Powered Generator stage rendered at the top of the Turn usage details dialog.
 * @param props - turn usage buckets, computed continuous power reading, cache-hit percent, and locale seat.
 * @returns stage card showing the live generator canvas, fractional 5-zone meter, and localized power copy.
 */
export const DeepshitTurnPowerStage = memo(function DeepshitTurnPowerStage({
  usage,
  reading,
  cacheHit,
  t,
}: {
  readonly usage: TurnTokenUsage
  readonly reading: TurnPowerReading
  readonly cacheHit: string | null
  readonly t: ChatViewSlotProps['t']
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hitNumeric = cacheHit === null ? 0 : Number.parseFloat(cacheHit)
  const isRecycled = cacheHit !== null && hitNumeric >= 60
  const freshWriteTokens = !isRecycled && usage.cacheWriteTokens !== undefined && usage.cacheWriteTokens > 0
    ? usage.cacheWriteTokens
    : null
  const overloadLabel = t('message.turnUsage.power.canvas.overload')
  const blackoutLabel = t('message.turnUsage.power.canvas.blackout')

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    if (prefersReducedMotion()) {
      drawPowerStageFrame(ctx, reading.lv, reading.score, 0.8, isRecycled, overloadLabel, blackoutLabel)
      return
    }
    let rafId = 0
    const render = (now: number): void => {
      drawPowerStageFrame(ctx, reading.lv, reading.score, now / 1000, isRecycled, overloadLabel, blackoutLabel)
      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)
    return () => { window.cancelAnimationFrame(rafId) }
  }, [reading.lv, reading.score, isRecycled, overloadLabel, blackoutLabel])

  const metricLabel = reading.blackout
    ? t('message.turnUsage.power.blackoutKwh', { kwh: reading.kwh })
    : t('message.turnUsage.power.kwh', { kwh: reading.kwh })

  return (
    <div
      className={css.stageCard}
      data-deepshit-turn-stage={reading.lv}
      data-turn-score={reading.score.toFixed(1)}
    >
      <canvas ref={canvasRef} width={304} height={234} className={css.stageCanvas} aria-hidden="true" />
      <div className={css.stageMeta}>
        <div className={css.badgeRow}>
          <span className={css.rankBadge} style={{ background: reading.bg, color: reading.textFg }}>
            {t(`message.turnUsage.power.${reading.lv}.name`)}
          </span>
          <span className={css.metricPill}>{metricLabel}</span>
        </div>
        <span className={css.flavor}>{t(`message.turnUsage.power.${reading.lv}.description`)}</span>
        <div className={css.meterBlock}>
          <div className={css.meterHead}>
            <span>{t('message.turnUsage.power.intensity')}</span>
            <span className={css.meterScore} style={{ color: reading.textFg }}>
              {t('message.turnUsage.power.score', { score: reading.score.toFixed(1) })}
            </span>
          </div>
          <div className={css.meterStrip} aria-hidden="true">
            {METER_SEGMENTS.map((segmentIndex) => {
              const fillPct = clamp(reading.score - segmentIndex, 0, 1) * 100
              return (
                <span key={segmentIndex} className={css.meterSeg}>
                  <span
                    className={css.meterFill}
                    style={{ width: `${fillPct.toFixed(1)}%`, background: reading.bar }}
                  />
                </span>
              )
            })}
          </div>
          <div className={css.meterTicks} aria-hidden="true">
            {METER_TICKS.map(tick => <span key={tick}>{tick}</span>)}
          </div>
        </div>
        {isRecycled && (
          <span className={css.ecoStamp} data-kind="recycled">
            {t('message.turnUsage.power.recycled', { percent: cacheHit })}
          </span>
        )}
        {freshWriteTokens !== null && (
          <span className={css.ecoStamp} data-kind="fresh">
            {t('message.turnUsage.power.fresh', { count: formatTokens(freshWriteTokens, t) })}
          </span>
        )}
      </div>
    </div>
  )
})

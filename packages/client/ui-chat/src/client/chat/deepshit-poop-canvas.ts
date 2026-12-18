/** Shared cartoon poop contours, motion easing, and comic burst primitives for DeepShit canvas meters. */

/** Primary dark navy ink for cartoon props and comic outlines. */
export const CARTOON_INK = '#15234A'

/** Deep espresso outline ink shared by every cartoon poop contour. */
export const POOP_INK = '#261307'

/** Bright comic starburst yellow. */
export const BURST_YELLOW = '#FFE14A'

/** Comic starburst coral core. */
export const BURST_CORAL = '#FF6363'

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

interface CachedPoopPaths {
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

let cachedPaths: CachedPoopPaths | null = null

function getPoopPaths(): CachedPoopPaths | null {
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

/**
 * Clamp a numeric value to `[min, max]`.
 * @param value - input number.
 * @param min - inclusive lower bound.
 * @param max - inclusive upper bound.
 * @returns clamped value.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Linearly interpolate between two numbers.
 * @param from - value at `t = 0`.
 * @param to - value at `t = 1`.
 * @param t - interpolation factor.
 * @returns interpolated value.
 */
export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

/**
 * Overshooting cubic ease-out curve for elastic pop entrances.
 * @param t - normalized progress in `[0, 1]`.
 * @param overshoot - overshoot constant.
 * @returns eased progress value.
 */
export function easeOutBack(t: number, overshoot = 1.65): number {
  const x = clamp(t, 0, 1) - 1
  return 1 + x * x * ((overshoot + 1) * x + overshoot)
}

/**
 * Standard cubic ease-out curve.
 * @param t - normalized progress in `[0, 1]`.
 * @returns eased progress value.
 */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3)
}

/**
 * Report whether the active browser environment requests reduced motion.
 * @returns `true` when `(prefers-reduced-motion: reduce)` matches.
 */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Fill and stroke the three-tier cartoon poop body at the current canvas origin.
 * @param ctx - target 2D canvas context.
 * @param mainColor - primary flat cel fill color.
 * @param shadeColor - underside flat shadow color.
 */
export function drawPoopShape(ctx: CanvasRenderingContext2D, mainColor: string, shadeColor: string): void {
  const paths = getPoopPaths()
  if (paths === null) return
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.fillStyle = mainColor
  ctx.fill(paths.bf)
  ctx.fillStyle = shadeColor
  ctx.fill(paths.bs)
  ctx.fillStyle = mainColor
  ctx.fill(paths.mf)
  ctx.fillStyle = shadeColor
  ctx.fill(paths.ms)
  ctx.fillStyle = mainColor
  ctx.fill(paths.tf)
  ctx.fillStyle = shadeColor
  ctx.fill(paths.ts)
  ctx.strokeStyle = POOP_INK
  ctx.lineWidth = 7
  ctx.stroke(paths.bl)
  ctx.stroke(paths.ml)
  ctx.stroke(paths.tl)
}

/**
 * Draw a two-layer comic starburst polygon behind high-energy characters.
 * @param ctx - target 2D canvas context.
 * @param cx - burst center X coordinate.
 * @param cy - burst center Y coordinate.
 * @param outerRadius - outer spike tip radius.
 * @param innerRadius - inner spike valley radius.
 * @param rotation - rotation angle in radians.
 * @param outerColor - outer starburst fill color.
 * @param innerColor - inner starburst fill color.
 */
export function drawComicBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  rotation: number,
  outerColor: string = BURST_YELLOW,
  innerColor: string = BURST_CORAL,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rotation)
  const poly = (spikes: number, r1: number, r2: number, fill: string, stroke: string | null): void => {
    ctx.beginPath()
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i / (spikes * 2)) * Math.PI * 2
      const radius = i % 2 === 0 ? r1 : r2
      if (i === 0) ctx.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius)
      else ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius)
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
  poly(12, outerRadius, innerRadius, outerColor, CARTOON_INK)
  poly(10, outerRadius * 0.65, innerRadius * 0.58, innerColor, null)
  ctx.restore()
}

// oxlint-disable-next-line typescript/ban-ts-comment -- the ported drawing code is untyped; player.ts is the typed entry point.
// @ts-nocheck -- Canvas and WebGL drawing ported unchanged from the DeepShit deletion-effect preview; the typed entry point is player.ts.
/** Frame renderers for the three Session deletion effects: toilet flush (A), black hole (B), and screen wash (C). */

// ============================================================
// SHARED ART PRIMITIVES
// ============================================================
const C = {
  ink: '#15234A',
  whale: '#4D6BFE',
  cheek: '#FF8DA3',
  spout: '#74C5FF',
  poopBrown: '#995A2A',
  poopBrownShade: '#723F1A',
  poopGold: '#F0B429',
  poopGoldShade: '#BA7D10',
  poopHot: '#C64829',
  poopHotShade: '#882A14',
  poopCosmic: '#7C4DFF',
  poopCosmicShade: '#4F28C9',
  poopInk: '#261307',
  stink: '#8CC447',
  gold: '#FFD43B',
}

const POOP_PATHS = {
  bf: new Path2D('M -31.5 -20 C -37.5 -13, -34.5 -1, -22.5 0 L 22.5 0 C 34.5 -1, 37.5 -13, 31.5 -20 C 27.5 -25, 18.5 -26, 0.5 -26 C -17.5 -26, -27.5 -25, -31.5 -20 Z'),
  bs: new Path2D('M -31.5 -9 C -29.5 -3, -24.5 0, -19.5 0 L 20.5 0 C 26.5 0, 31.5 -3, 33.5 -9 C 20.5 -6, -17.5 -6, -31.5 -9 Z'),
  bl: new Path2D('M -31.5 -20 C -37.5 -13, -34.5 -1, -22.5 0 L 22.5 0 C 34.5 -1, 37.5 -13, 31.5 -20'),
  mf: new Path2D('M -24.5 -41 C -31.5 -36, -30.5 -22, -18.5 -21 L 19.5 -21 C 31.5 -22, 32.5 -36, 25.5 -41 C 20.5 -45, 10.5 -46, 0.5 -46 C -9.5 -46, -19.5 -45, -24.5 -41 Z'),
  ms: new Path2D('M -27.5 -29 C -25.5 -24, -21.5 -22, -15.5 -22 L 17.5 -22 C 23.5 -22, 27.5 -24, 29.5 -29 C 15.5 -26, -13.5 -26, -27.5 -29 Z'),
  ml: new Path2D('M -24.5 -41 C -32.5 -35, -30.5 -22, -19.5 -21 C -6.5 -19, 7.5 -19, 20.5 -21 C 31.5 -22, 33.5 -35, 25.5 -41'),
  tf: new Path2D('M -18.5 -43 C -23.5 -53, -14.5 -61, -3.5 -62 C -4.5 -72, 1.5 -79, 11.5 -79 C 6.5 -73, 7.5 -66, 12.5 -61 C 21.5 -58, 25.5 -51, 19.5 -43 Z'),
  ts: new Path2D('M -17.5 -47 C -7.5 -44, 8.5 -44, 18.5 -47 L 17.5 -43 L -16.5 -43 Z'),
  tl: new Path2D('M -18.5 -43 C -23.5 -53, -14.5 -61, -3.5 -62 C -4.5 -72, 1.5 -79, 11.5 -79 C 6.5 -73, 7.5 -66, 12.5 -61 C 21.5 -58, 25.5 -51, 19.5 -43 C 9.5 -40, -8.5 -40, -18.5 -43 Z'),
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const smoothstep = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) }
const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3)
const easeInCubic = (t) => { const x = clamp(t, 0, 1); return x * x * x }
const easeOutBack = (t, s = 1.65) => { const x = clamp(t, 0, 1) - 1; return 1 + x * x * ((s + 1) * x + s) }

function toneColors(tone) {
  if (tone === 'gold') return [C.poopGold, C.poopGoldShade]
  if (tone === 'hot') return [C.poopHot, C.poopHotShade]
  if (tone === 'cosmic') return [C.poopCosmic, C.poopCosmicShade]
  return [C.poopBrown, C.poopBrownShade]
}

function drawCartoonPoop(ctx, tone, faceMode, t) {
  const [m, s] = toneColors(tone)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  ctx.fillStyle = m; ctx.fill(POOP_PATHS.bf)
  ctx.fillStyle = s; ctx.fill(POOP_PATHS.bs)
  ctx.fillStyle = m; ctx.fill(POOP_PATHS.mf)
  ctx.fillStyle = s; ctx.fill(POOP_PATHS.ms)
  ctx.fillStyle = m; ctx.fill(POOP_PATHS.tf)
  ctx.fillStyle = s; ctx.fill(POOP_PATHS.ts)
  ctx.strokeStyle = C.poopInk; ctx.lineWidth = 7
  ctx.stroke(POOP_PATHS.bl); ctx.stroke(POOP_PATHS.ml); ctx.stroke(POOP_PATHS.tl)

  if (faceMode === 'panic') {
    const j = Math.sin(t * 48) * 1.4
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = C.poopInk; ctx.lineWidth = 3.2
    ctx.beginPath(); ctx.ellipse(-11, -30, 7.5, 8.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.ellipse(11, -30, 7.5, 8.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath(); ctx.arc(-11 + j, -30, 2.5, 0, Math.PI * 2); ctx.arc(11 - j, -30, 2.5, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#3B1218'
    ctx.beginPath(); ctx.ellipse(0, -15, 8.8, 6.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  } else if (faceMode === 'dizzy') {
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = C.poopInk; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(-11, -30, 7.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(11, -30, 7.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.strokeStyle = C.poopInk; ctx.lineWidth = 2.4
    for (const ex of [-11, 11]) {
      ctx.beginPath()
      for (let k = 0; k < 14; k++) {
        const a = k * 0.65 + t * 18
        const r = k * 0.42
        if (k === 0) ctx.moveTo(ex + Math.cos(a) * r, -30 + Math.sin(a) * r)
        else ctx.lineTo(ex + Math.cos(a) * r, -30 + Math.sin(a) * r)
      }
      ctx.stroke()
    }
    ctx.fillStyle = '#3B1218'
    ctx.beginPath(); ctx.arc(0, -15, 6.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  } else if (faceMode === 'agony') {
    ctx.fillStyle = '#FF5C77'
    ctx.beginPath(); ctx.ellipse(-20, -22, 6.5, 3.8, 0, 0, Math.PI * 2); ctx.ellipse(20, -22, 6.5, 3.8, 0, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = C.poopInk; ctx.lineWidth = 4.6
    ctx.beginPath(); ctx.moveTo(-20, -37); ctx.lineTo(-6, -30); ctx.lineTo(-20, -23); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(20, -37); ctx.lineTo(6, -30); ctx.lineTo(20, -23); ctx.stroke()
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = C.poopInk; ctx.lineWidth = 3.4
    ctx.beginPath(); ctx.roundRect(-16, -20, 32, 12, 5); ctx.fill(); ctx.stroke()
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(-16, -14); ctx.lineTo(16, -14)
    ctx.moveTo(-7, -20); ctx.lineTo(-7, -8)
    ctx.moveTo(0, -20); ctx.lineTo(0, -8)
    ctx.moveTo(7, -20); ctx.lineTo(7, -8)
    ctx.stroke()
    ctx.save()
    ctx.translate(18, -52)
    const vp = 1 + Math.sin(t * 24) * 0.18
    ctx.scale(vp, vp)
    ctx.strokeStyle = '#FF2D55'; ctx.lineWidth = 3.8
    ctx.beginPath()
    ctx.moveTo(-8, -3); ctx.quadraticCurveTo(-3, -3, -3, -8)
    ctx.moveTo(8, -3); ctx.quadraticCurveTo(3, -3, 3, -8)
    ctx.moveTo(-8, 3); ctx.quadraticCurveTo(-3, 3, -3, 8)
    ctx.moveTo(8, 3); ctx.quadraticCurveTo(3, 3, 3, 8)
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle = C.spout; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4
    const sd = (t * 2.1) % 1
    ctx.beginPath(); ctx.arc(-28 - sd * 15, -44 - sd * 18, 4.4 * (1 - sd * 0.4), 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(28 + sd * 13, -38 - sd * 15, 3.8 * (1 - sd * 0.4), 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  } else {
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = C.poopInk; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(-10, -29, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(10, -29, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.fillStyle = C.poopInk
    ctx.beginPath(); ctx.arc(-9.5, -29, 2.5, 0, Math.PI * 2); ctx.arc(10.5, -29, 2.5, 0, Math.PI * 2); ctx.fill()
  }
}

function drawSparkle(ctx, x, y, r, rot, alpha, fill = '#FFE14A') {
  if (alpha <= 0.01 || r <= 0.5) return
  ctx.save()
  ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = alpha
  ctx.fillStyle = fill; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.8
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const rad = i % 2 === 0 ? r : r * 0.28
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad)
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad)
  }
  ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.restore()
}


// ============================================================
// SHARED DYNAMIC DELETION METRIC READER (Single source of truth for Modal, Scheme A, B & C!)
//   Intelligently reads the exact items being deleted (title, MB, subagents, scratch files, poop count)
//   and omits any 0-count metric automatically — zero hardcoded dummy filenames!
// ============================================================
function parseSizeMetric(sizeStr) {
  const m = String(sizeStr || '').trim().match(/^([\d.]+)\s*([A-Za-z]+)$/)
  return m ? { val: parseFloat(m[1]), unit: m[2] } : { val: 0, unit: 'MB' }
}

function buildDeletionMetrics(session) {
  const items = []
  const shortTitle = session.title.length > 10 ? session.title.slice(0, 9) + '…' : session.title
  items.push({ kind: 'title', isTitle: true, label: shortTitle, num: null, format: () => shortTitle })

  if (session.descendants > 0) {
    const n = session.descendants
    items.push({
      kind: 'subagents',
      isTitle: false,
      label: `${n} 个子智能体`,
      num: n,
      format: ratio => `${Math.max(0, Math.ceil(n * ratio))} 个子智能体`,
    })
  }
  if (session.scratchFiles > 0) {
    const n = session.scratchFiles
    items.push({
      kind: 'files',
      isTitle: false,
      label: `${n} 个临时文件`,
      num: n,
      format: ratio => `${Math.max(0, Math.ceil(n * ratio))} 个临时文件`,
    })
  }
  const sz = parseSizeMetric(session.scratchSize)
  if (sz.val > 0) {
    items.push({
      kind: 'size',
      isTitle: false,
      label: session.scratchSize,
      num: sz.val,
      format: ratio => `${Math.max(0, sz.val * ratio).toFixed(1)} ${sz.unit}`,
    })
  }
  if (session.poopCount > 0) {
    const n = session.poopCount
    items.push({
      kind: 'poops',
      isTitle: false,
      label: `${n} 坨聊天记录`,
      num: n,
      format: ratio => `${Math.max(0, Math.ceil(n * ratio))} 坨聊天记录`,
    })
  }
  return items
}

// ============================================================
// SCHEME A (3.10s · 100% OPAQUE STAGE + DYNAMIC SESSION CHIPS + LIVE DRAIN COUNTDOWN!)
// ============================================================
function buildSchemeA(W, H, session) {
  const cx = W * 0.5
  const cy = H * 0.56
  const bowlRx = Math.min(W, H) * 0.33
  const bowlRy = bowlRx * 1.10
  const tones = [session.tone, 'brown', 'gold', 'hot', 'cosmic']
  const cries = ['扑通!!', '别按冲水!', '救命啊!!']
  const poops = []
  const count = Math.max(5, Math.min(10, session.poopCount))
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.45
    const r = bowlRx * (0.24 + (i % 3) * 0.16)
    poops.push({
      ang0: a, r0: r, tone: tones[i % tones.length],
      size: 0.36 + (i % 3) * 0.10,
      cry: i < 3 ? cries[i] : null,
      dropStart: 0.02 + (i % 4) * 0.032,
      hitAt: 0.055 + (i % 4) * 0.042 + (i >= 4 ? 0.022 : 0),
      suckDelay: (i / count) * 0.14,
    })
  }
  // Intelligently read ALL active deletion items (title, subagents, scratch files, MB) into randomized swirl slots!
  const metrics = buildDeletionMetrics(session).slice(0, 4)
  const baseAngle = Math.random() * Math.PI * 2
  const scraps = metrics.map((m, idx) => ({
    ...m,
    ang0: baseAngle + (idx / metrics.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.35,
    r0: bowlRx * (0.42 + (idx % 2) * 0.11 + Math.random() * 0.05),
  }))
  const splashes = Array.from({ length: 30 }, (_, i) => ({
    ang: (i / 30) * Math.PI * 2, speed: 0.9 + (i % 5) * 0.3, r: 4 + (i % 4) * 2.4,
  }))

  return (ctx, p, t, isLight) => {
    // 100% OPAQUE during [0.05 .. 0.78] so the old dead session NEVER peeks behind!
    // Smooth 0.70s cross-fade reveal from p = 0.78 -> 1.00 directly onto the freshly updated UI!
    const stageIn = smoothstep(clamp(p / 0.055, 0, 1))
    const stageOut = 1 - smoothstep(clamp((p - 0.78) / 0.22, 0, 1))
    const alpha = stageIn * stageOut

    ctx.save()
    const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.max(W, H) * 0.8)
    if (isLight) {
      bg.addColorStop(0, '#E2E8F0')
      bg.addColorStop(1, '#CBD5E1')
    } else {
      bg.addColorStop(0, '#131B2E')
      bg.addColorStop(1, '#070A13')
    }
    ctx.fillStyle = bg
    ctx.globalAlpha = alpha
    ctx.fillRect(0, 0, W, H)
    ctx.restore()

    const pop = easeOutBack(clamp(p / 0.09, 0, 1), 1.15)
    const shake = (p > 0.22 && p < 0.74) ? Math.sin(clamp((p - 0.22) / 0.52, 0, 1) * Math.PI) * 3.0 : 0

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(cx + Math.sin(t * 68) * shake, cy + Math.cos(t * 54) * shake)
    ctx.scale(pop, pop)

    // 1. TOP PORCELAIN CISTERN TANK + CHROME FLUSH HANDLE
    const tankW = bowlRx * 1.92
    const tankH = bowlRy * 0.44
    const tankY = -bowlRy - tankH * 0.58
    ctx.fillStyle = 'rgba(0,0,0,0.32)'
    ctx.beginPath(); ctx.ellipse(0, 16, bowlRx * 1.18, bowlRy * 1.08, 0, 0, Math.PI * 2); ctx.fill()

    ctx.fillStyle = '#E2E8F0'; ctx.strokeStyle = C.ink; ctx.lineWidth = 5.5
    ctx.beginPath(); ctx.roundRect(-tankW / 2, tankY, tankW, tankH, 18); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#F8FAFC'
    ctx.beginPath(); ctx.roundRect(-tankW / 2 + 8, tankY + 6, tankW - 16, tankH - 18, 13); ctx.fill(); ctx.stroke()

    const leverPress = smoothstep(clamp((p - 0.17) / 0.07, 0, 1)) * (1 - smoothstep(clamp((p - 0.34) / 0.10, 0, 1)))
    ctx.fillStyle = '#CBD5E1'
    ctx.beginPath(); ctx.arc(0, tankY + tankH * 0.44, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.fillStyle = leverPress > 0.2 ? '#60A5FA' : '#F1F5F9'
    ctx.beginPath(); ctx.arc(0, tankY + tankH * 0.44 + leverPress * 3, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.save()
    ctx.translate(-tankW / 2 - 4, tankY + tankH * 0.5)
    ctx.rotate(0.10 - leverPress * 0.72)
    ctx.fillStyle = '#CBD5E1'; ctx.lineWidth = 4
    ctx.beginPath(); ctx.roundRect(-42, -7, 46, 14, 7); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#6B98FF'
    ctx.beginPath(); ctx.roundRect(-48, -9, 18, 18, 6); ctx.fill(); ctx.stroke()
    ctx.restore()

    // 2. OUTER CERAMIC TOILET SEAT & RIM
    ctx.fillStyle = '#F8FAFC'; ctx.strokeStyle = C.ink; ctx.lineWidth = 6
    ctx.beginPath(); ctx.ellipse(0, 0, bowlRx * 1.08, bowlRy * 1.02, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#E2E8F0'
    ctx.beginPath(); ctx.ellipse(0, 4, bowlRx * 0.84, bowlRy * 0.78, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()

    // 3. WATER BASIN (CLIPPED)
    ctx.save()
    ctx.beginPath(); ctx.ellipse(0, 6, bowlRx * 0.81, bowlRy * 0.75, 0, 0, Math.PI * 2); ctx.clip()

    const swirlIntensity = smoothstep(clamp((p - 0.21) / 0.13, 0, 1)) * (1 - smoothstep(clamp((p - 0.72) / 0.14, 0, 1)))
    const waterGrad = ctx.createRadialGradient(0, 12, 10, 0, 8, bowlRy * 0.82)
    waterGrad.addColorStop(0, swirlIntensity > 0.15 ? '#0C4A6E' : '#38BDF8')
    waterGrad.addColorStop(0.55, swirlIntensity > 0.15 ? '#0284C7' : '#7DD3FC')
    waterGrad.addColorStop(1, '#E0F2FE')
    ctx.fillStyle = waterGrad
    ctx.fillRect(-bowlRx, -bowlRy, bowlRx * 2, bowlRy * 2)

    if (swirlIntensity < 0.3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.ellipse(0, 14, bowlRx * 0.45 + Math.sin(t * 5) * 3, bowlRy * 0.38, 0, -2.2, -0.8); ctx.stroke()
    }

    // 8 Rim Water Jets
    if (swirlIntensity > 0.05) {
      ctx.save()
      ctx.strokeStyle = '#FFFFFF'; ctx.lineCap = 'round'; ctx.lineWidth = 4.5
      ctx.globalAlpha = swirlIntensity * 0.85
      for (let j = 0; j < 8; j++) {
        const a = (j / 8) * Math.PI * 2 + 0.2
        const x0 = Math.cos(a) * bowlRx * 0.80, y0 = 6 + Math.sin(a) * bowlRy * 0.74
        const a2 = a + 0.55
        const x1 = Math.cos(a2) * bowlRx * 0.56, y1 = 6 + Math.sin(a2) * bowlRy * 0.52
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0+x1)*0.55, (y0+y1)*0.55, x1, y1); ctx.stroke()
      }
      ctx.restore()
    }

    // Spinning Water Vortex Ribbons
    if (swirlIntensity > 0.02) {
      ctx.save()
      ctx.translate(0, 14); ctx.scale(1.0, 0.92); ctx.rotate(t * (6 + swirlIntensity * 11.5))
      for (let arm = 0; arm < 6; arm++) {
        ctx.save(); ctx.rotate((arm / 6) * Math.PI * 2)
        ctx.strokeStyle = arm % 2 === 0 ? '#FFFFFF' : '#BAE6FD'
        ctx.lineWidth = 5.5 * swirlIntensity; ctx.lineCap = 'round'; ctx.globalAlpha = 0.85 * swirlIntensity
        ctx.beginPath()
        for (let s = 0; s <= 20; s++) {
          const f = s / 20; const ang = f * 2.9; const rr = bowlRx * (0.08 + f * 0.72)
          if (s === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr)
          else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr)
        }
        ctx.stroke(); ctx.restore()
      }
      ctx.restore()
    }

    // Central Siphon Drain
    const drainR = bowlRx * (0.14 + swirlIntensity * 0.14)
    ctx.fillStyle = '#0F172A'; ctx.strokeStyle = '#0284C7'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.ellipse(0, 14, drainR, drainR * 0.86, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()

    // Concentric water impact ripples & splash droplets
    poops.forEach((poop) => {
      if (p >= poop.hitAt && p < poop.hitAt + 0.16) {
        const rp = (p - poop.hitAt) / 0.16
        const tx = Math.cos(poop.ang0) * poop.r0
        const ty = 14 + Math.sin(poop.ang0) * poop.r0 * 0.92
        ctx.save()
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3.5 * (1 - rp)
        ctx.globalAlpha = (1 - rp) * 0.95
        ctx.beginPath(); ctx.ellipse(tx, ty, 12 + rp * 54, 10 + rp * 44, 0, 0, Math.PI * 2); ctx.stroke()
        ctx.lineWidth = 2 * (1 - rp)
        ctx.beginPath(); ctx.ellipse(tx, ty, 6 + rp * 34, 5 + rp * 28, 0, 0, Math.PI * 2); ctx.stroke()
        ctx.fillStyle = '#E0F2FE'
        for (let d = 0; d < 8; d++) {
          const da = (d / 8) * Math.PI * 2 + poop.ang0
          const dist = 10 + easeOutCubic(rp) * 44
          const dy = -Math.sin(rp * Math.PI) * 26
          ctx.beginPath()
          ctx.arc(tx + Math.cos(da) * dist, ty + Math.sin(da) * dist * 0.8 + dy, 4.2 * (1 - rp * 0.7), 0, Math.PI * 2); ctx.fill()
        }
        ctx.restore()
      }
    })

    // Actual Deleted Session Title Card & Dynamic Metrics (MB / subagents / scratch files) draining live into siphon!
    if (p > 0.12 && p < 0.75) {
      const pull = smoothstep(clamp((p - 0.28) / 0.44, 0, 1))
      const enter = easeOutBack(clamp((p - 0.12) / 0.08, 0, 1), 1.3)
      const remainRatio = clamp(1 - smoothstep(clamp((p - 0.34) / 0.36, 0, 1)), 0, 1)
      ctx.font = 'bold 10.5px ui-monospace, sans-serif'
      scraps.forEach((sc) => {
        const ang = sc.ang0 + pull * 8.4
        const r = sc.r0 * (1 - Math.pow(pull, 1.2))
        const scale = enter * (1 - pull * 0.94)
        if (scale > 0.06) {
          const dynText = sc.format ? sc.format(remainRatio) : sc.label
          // Measure max label width so pill stays rock-steady while numbers tick down cleanly!
          const bw = Math.max(78, Math.ceil(ctx.measureText(sc.label).width) + 22)
          ctx.save()
          ctx.translate(Math.cos(ang) * r, 14 + Math.sin(ang) * r * 0.88)
          ctx.rotate(ang); ctx.scale(scale, scale)
          ctx.fillStyle = sc.isTitle ? '#1E293B' : '#FFFFFF'
          ctx.strokeStyle = sc.isTitle ? '#60A5FA' : C.ink
          ctx.lineWidth = 2.5
          ctx.beginPath(); ctx.roundRect(-bw / 2, -12, bw, 24, 6); ctx.fill(); ctx.stroke()
          ctx.fillStyle = sc.isTitle ? '#F8FAFC' : C.ink
          ctx.font = 'bold 10.5px ui-monospace, sans-serif'
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillText(dynText, 0, 1)
          ctx.restore()
        }
      })
    }

    // Landed poops swirling down siphon
    if (p < 0.78) {
      poops.forEach((poop) => {
        if (p < poop.hitAt) return
        const suckStart = 0.26 + poop.suckDelay
        const suck = smoothstep(clamp((p - suckStart) / 0.44, 0, 1))
        if (suck >= 0.98) return
        const impactBounce = p < poop.hitAt + 0.09 ? Math.sin(((p - poop.hitAt) / 0.09) * Math.PI) * 0.24 : 0
        const ang = poop.ang0 + suck * 10.5 + (p < suckStart ? Math.sin(t * 5 + poop.ang0) * 0.07 : 0)
        const rr = poop.r0 * (1 - Math.pow(suck, 1.15))
        const px = Math.cos(ang) * rr
        const py = 14 + Math.sin(ang) * rr * 0.92 + (p < suckStart ? Math.sin(t * 7 + poop.ang0) * 3.5 : 0)
        const sc = poop.size * (1 - suck * 0.92)
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(suck > 0.05 ? ang * 1.4 : Math.sin(t * 16 + poop.ang0) * 0.1)
        ctx.scale(sc * (1 + impactBounce + suck * 0.35), sc * (1 - impactBounce * 0.7 - suck * 0.22))
        drawCartoonPoop(ctx, poop.tone, suck > 0.08 ? 'dizzy' : 'panic', t)
        ctx.restore()

        if (poop.cry && p > poop.hitAt + 0.02 && suck < 0.18) {
          ctx.save()
          ctx.translate(px + 18, py - 32 * sc - 10)
          ctx.fillStyle = '#FFE14A'; ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4
          ctx.beginPath(); ctx.roundRect(-28, -12, 56, 21, 6); ctx.fill(); ctx.stroke()
          ctx.fillStyle = C.ink; ctx.font = 'bold 10.5px sans-serif'
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillText(poop.cry, 0, -1)
          ctx.restore()
        }
      })
    }

    if (swirlIntensity > 0.05) {
      splashes.forEach((sp, i) => {
        const a = sp.ang + t * (4 + sp.speed * 4)
        const rr = bowlRx * (0.28 + ((i * 0.19 + t * 0.7) % 0.50))
        ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = swirlIntensity * 0.8
        ctx.beginPath(); ctx.arc(Math.cos(a) * rr, 12 + Math.sin(a) * rr * 0.9, sp.r, 0, Math.PI * 2); ctx.fill()
      })
    }

    if (p > 0.74) {
      const rp = clamp((p - 0.74) / 0.22, 0, 1)
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.globalAlpha = (1 - rp) * 0.85
      ctx.beginPath()
      ctx.ellipse(0, 14, bowlRx * 0.18 + rp * bowlRx * 0.55, bowlRy * 0.16 + rp * bowlRy * 0.48, 0, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.restore()

    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.ellipse(0, 0, bowlRx * 0.96, bowlRy * 0.90, 0, -2.55, -1.85); ctx.stroke()

    // Airborne plummeting poops
    poops.forEach((poop) => {
      if (p >= poop.dropStart && p < poop.hitAt) {
        const fp = easeInCubic((p - poop.dropStart) / Math.max(0.01, poop.hitAt - poop.dropStart))
        const tx = Math.cos(poop.ang0) * poop.r0
        const ty = 14 + Math.sin(poop.ang0) * poop.r0 * 0.92
        ctx.save()
        ctx.fillStyle = 'rgba(15, 23, 42, 0.28)'
        ctx.beginPath(); ctx.ellipse(tx, ty, 30 * (0.4 + fp * 0.6), 14 * (0.4 + fp * 0.6), 0, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
        const curY = ty - (1 - fp) * 165
        const curSc = poop.size * lerp(2.15, 1.0, fp)
        ctx.save()
        ctx.translate(tx, curY)
        ctx.rotate((1 - fp) * 0.45 * (poop.ang0 > 3 ? 1 : -1))
        ctx.scale(curSc * (1 - fp * 0.1), curSc * (1 + fp * 0.18))
        drawCartoonPoop(ctx, poop.tone, 'panic', t)
        ctx.restore()
      }
    })

    if (p > 0.74) {
      const sp = clamp((p - 0.74) / 0.22, 0, 1)
      const sPop = easeOutBack(clamp(sp * 2.2, 0, 1), 1.6)
      drawSparkle(ctx, -bowlRx * 0.42, -bowlRy * 0.35, 28 * sPop, sp * 0.9, 1)
      drawSparkle(ctx, bowlRx * 0.48, -bowlRy * 0.22, 22 * sPop, -sp * 1.1, 1)
      drawSparkle(ctx, bowlRx * 0.30, bowlRy * 0.42, 24 * sPop, sp * 1.2, 1)
    }

    ctx.restore()
  }
}

// ============================================================
// WEBGL / GLSL GENERAL-RELATIVISTIC GARGANTUA BLACK HOLE + VOLUMETRIC SUPERNOVA RENDERER
//   - Exact Schwarzschild photon geodesic ray-bending (a = -1.5 * rs * h^2 * r / |r|^5)
//   - Gravitationally-lensed 3D procedural starfield & dusty Milky Way nebula
//   - Seamless 3D fBm turbulent differential-rotation accretion disk + Relativistic Doppler Beaming
//   - Razor-sharp Einstein photon ring & pure void-black event horizon shadow
//   - Volumetric 3D fBm Sedov-Taylor supernova remnant fireball, bipolar relativistic jets & ACES filmic tone mapping
// ============================================================
let astroGLSingleton = null
function getAstroGL() {
  if (astroGLSingleton !== null) return astroGLSingleton
  try {
    const glCanvas = document.createElement('canvas')
    const gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
      || glCanvas.getContext('experimental-webgl', { alpha: false, antialias: false, depth: false, stencil: false })
    if (!gl) { astroGLSingleton = false; return false }

    const vertSrc = `
      attribute vec2 aPos;
      void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
    `

    const fragSrc = `
      precision highp float;
      uniform vec2 uRes;
      uniform float uTime;
      uniform float uBhScale;
      uniform float uFeed;
      uniform float uPinch;
      uniform float uBlast;
      uniform float uBgWarmth;

      // Artifact-free 3D hash (Dave Hoskins)
      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      vec3 hash33(vec3 p3) {
        p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yxz + 33.33);
        return fract((p3.xxy + p3.yxx) * p3.zyx);
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(
            mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
            mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
            f.y
          ),
          mix(
            mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
            mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
            f.y
          ),
          f.z
        );
      }

      const mat3 FBM_ROT = mat3(
         0.80,  0.60,  0.00,
        -0.60,  0.80,  0.00,
         0.00,  0.00,  1.00
      );

      float fbm4(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise3(p);
          p = FBM_ROT * p * 2.04 + vec3(13.1, 7.7, 5.3);
          a *= 0.5;
        }
        return v;
      }

      float fbm3(vec3 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 3; i++) {
          v += a * noise3(p);
          p = FBM_ROT * p * 2.07 + vec3(9.3, 4.1, 11.7);
          a *= 0.48;
        }
        return v;
      }

      // Physical Blackbody radiation color ramp (linear HDR)
      vec3 blackbody(float temp) {
        vec3 c0 = vec3(0.28, 0.025, 0.004);
        vec3 c1 = vec3(0.92, 0.22, 0.025);
        vec3 c2 = vec3(1.00, 0.64, 0.16);
        vec3 c3 = vec3(1.00, 0.94, 0.80);
        vec3 c4 = vec3(0.86, 0.94, 1.00);
        vec3 col = mix(c0, c1, smoothstep(0.04, 0.30, temp));
        col = mix(col, c2, smoothstep(0.28, 0.62, temp));
        col = mix(col, c3, smoothstep(0.58, 0.95, temp));
        col = mix(col, c4, smoothstep(0.95, 1.40, temp));
        return col;
      }

      // Gravitationally-lensable 3D deep-space starfield & faint dusty Milky Way
      vec3 sampleSpace(vec3 dir, float warmAmt) {
        vec3 d = normalize(dir);
        vec3 col = mix(vec3(0.004, 0.005, 0.011), vec3(0.016, 0.008, 0.006), warmAmt);

        // Subtle diagonal galactic nebula band
        float band = exp(-pow(dot(d, normalize(vec3(0.32, 0.86, 0.39))) * 3.8, 2.0));
        float neb = fbm3(d * 4.2 + vec3(1.4, -0.8, 2.1));
        float dust = smoothstep(0.36, 0.72, fbm3(d * 8.5 + vec3(-2.3, 1.9, 0.4)));
        col += band * (0.045 * neb) * mix(vec3(0.24, 0.32, 0.56), vec3(0.62, 0.38, 0.22), neb) * (1.0 - 0.65 * dust);

        // Layer 1: bright crisp stars (lenses cleanly into Einstein arcs near photon sphere)
        vec3 p1 = d * 68.0;
        vec3 id1 = floor(p1);
        vec3 f1 = fract(p1) - 0.5;
        vec3 h1 = hash33(id1);
        if (h1.x > 0.935) {
          vec3 off = (h1 - 0.5) * 0.62;
          float dist = length(f1 - off);
          float sz = mix(0.025, 0.068, h1.y);
          float star = exp(-dist * dist / (sz * sz));
          vec3 sCol = mix(vec3(1.0, 0.82, 0.62), vec3(0.76, 0.88, 1.0), h1.z);
          float tw = 0.78 + 0.22 * sin(uTime * 3.5 + h1.y * 40.0);
          col += sCol * star * tw * mix(0.6, 1.65, h1.y);
        }

        // Layer 2: dense faint distant stars
        vec3 p2 = d * 138.0;
        vec3 id2 = floor(p2);
        vec3 f2 = fract(p2) - 0.5;
        vec3 h2 = hash33(id2 + 19.7);
        if (h2.x > 0.915) {
          vec3 off = (h2 - 0.5) * 0.65;
          float dist = length(f2 - off);
          float star = exp(-dist * dist / 0.0022);
          vec3 sCol = mix(vec3(1.0, 0.88, 0.75), vec3(0.80, 0.90, 1.0), h2.z);
          col += sCol * star * 0.55 * h2.y;
        }

        return col;
      }

      // Silky, uniform Interstellar Gargantua plasma evaluation (no vinyl-record stripes, no lopsided bulge!)
      vec4 evalAccretionDisk(vec3 hit, vec3 rayDir, float rs, float rIn, float rOut) {
        float hr = length(hit.xz);
        if (hr < rIn * 0.92 || hr > rOut * 1.04) return vec4(0.0);
        float rNorm = clamp((hr - rIn) / (rOut - rIn), 0.0, 1.0);

        // Smooth bright inner halo transitioning organically into long silky outer wings
        float innerEdge = smoothstep(0.0, 0.055, rNorm);
        float outerEdge = pow(1.0 - smoothstep(0.04, 1.0, rNorm), 2.35);
        float radMask = innerEdge * outerEdge;
        if (radMask < 0.002) return vec4(0.0);

        float phi = atan(hit.z, hit.x);
        float shearRate = 1.65 + uFeed * 1.05 + uPinch * 2.0;
        float angSpeed = shearRate / pow(rNorm + 0.22, 0.78);
        float spiralPhi = phi + uTime * angSpeed - log(hr / rIn + 0.16) * 2.9;

        // Pure continuous 3D spiral fBm turbulence — silky photographic gas, ZERO harsh concentric stripes!
        vec2 sc1 = vec2(cos(spiralPhi), sin(spiralPhi));
        vec3 pA = vec3(sc1 * (1.4 + rNorm * 2.2), rNorm * 4.5 - uTime * 0.22);
        float warp = fbm3(pA);

        float spiralPhi2 = spiralPhi + (warp - 0.5) * 1.15;
        vec2 sc2 = vec2(cos(spiralPhi2), sin(spiralPhi2));
        float nGas = fbm4(vec3(sc2 * (2.0 + rNorm * 3.0), rNorm * 7.2 - uTime * 0.35));
        float nWisp = fbm3(vec3(sc2 * (3.8 + rNorm * 4.2), rNorm * 11.5 + uTime * 0.45));

        // Soft velvety cloud structure (never ridged vinyl stripes)
        float gasMix = mix(0.62, 1.0, smoothstep(0.15, 0.88, nGas * 0.70 + nWisp * 0.35));
        float density = radMask * gasMix;

        // Ultra-balanced Interstellar cinema lighting (minimal Doppler skew -> even, uniform circular halo!)
        vec3 orbitVel = normalize(vec3(-hit.z, 0.0, hit.x));
        float dopp = dot(orbitVel, -rayDir);
        float beaming = 1.0 + 0.08 * dopp;

        float iscoGlow = exp(-rNorm * 8.5) * (0.55 + uFeed * 0.72 + uPinch * 1.15);
        float temp = clamp(
          (1.0 - pow(rNorm, 0.55)) * (0.68 + 0.34 * nGas)
          + dopp * 0.04
          + iscoGlow * 0.38
          + uFeed * 0.12
          + uPinch * 0.28,
          0.08, 1.18
        );

        vec3 emitCol = blackbody(temp);
        float brightness = (1.12 + uFeed * 0.65 + uPinch * 1.15) * beaming * (density * 1.38 + iscoGlow * radMask * 0.62);
        float opacity = clamp(density * 0.78 + iscoGlow * radMask * 0.32, 0.0, 0.92);

        return vec4(emitCol * brightness, opacity);
      }

      // ACES Filmic Tone Mapping
      vec3 acesFilm(vec3 x) {
        float a = 2.51;
        float b = 0.03;
        float c = 2.43;
        float d = 0.59;
        float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      void main() {
        vec2 uvRaw = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
        // Graceful ~17.5 deg Interstellar movie diagonal tilt (rising bottom-left -> top-right, matching reference!)
        float tilt = 0.305;
        float ct = cos(tilt), st = sin(tilt);
        vec2 uv = mat2(ct, -st, st, ct) * uvRaw;

        // EXACT EQUATORIAL INTERSTELLAR CAMERA (ro.y = 0.035 -> ~0.16 deg!):
        // Guarantees a 100% PERFECT UNIFORM ROUND BLACK CIRCLE in the dead center,
        // split 50% / 50% identically by the sleek glowing diagonal accretion band,
        // with completely symmetrical top & bottom Einstein gravitational halos!
        vec3 ro = vec3(0.0, 0.035, -12.0);
        vec3 fwd = normalize(-ro);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 up = cross(fwd, right);
        vec3 rd = normalize(fwd * 2.02 + right * uv.x + up * uv.y);

        vec3 accumCol = vec3(0.0);
        float transmittance = 1.0;

        if (uBhScale > 0.004) {
          float rs = 0.280 * uBhScale;
          float rIn = rs * 2.15;
          float rOut = rs * 15.20;
          // Finite smooth volumetric thickness so the edge-on equatorial band slices cleanly 50/50 across the center!
          float diskThick = rs * 0.23;

          vec3 pos = ro;
          vec3 vel = rd;
          vec3 hVec = cross(pos, vel);
          float h2 = dot(hVec, hVec);

          bool hitHorizon = false;
          float photonGlow = 0.0;

          for (int i = 0; i < 108; i++) {
            float r = length(pos);

            if (r < rs * 1.04) {
              hitHorizon = true;
              break;
            }
            if (r > 24.0 && dot(pos, vel) > 0.0) {
              break;
            }

            float dt = clamp((r - rs * 0.85) * 0.070, 0.018, 0.28);

            // Exact Schwarzschild GR photon geodesic deflection (perfectly isotropic -> 100% circular shadow!)
            float r2 = r * r;
            float r5 = r2 * r2 * r;
            vec3 acc = -1.5 * rs * h2 * pos / max(r5, 1e-5);
            vec3 prevPos = pos;
            vel = normalize(vel + acc * dt);
            pos += vel * dt;

            // Even, uniform circular Einstein photon ring framing the perfect black circle
            float pDist = abs(r - rs * 1.52) / max(rs * 0.085, 0.006);
            photonGlow += exp(-pDist * pDist) * dt * (0.24 + uFeed * 0.22 + uPinch * 0.65) / max(rs, 0.08);

            // Smooth volumetric equatorial plasma slice (renders BOTH the 50/50 front band & symmetrical lensed halos!)
            float hr = length(pos.xz);
            if (hr > rIn * 0.96 && hr < rOut * 1.02) {
              float rNorm = clamp((hr - rIn) / (rOut - rIn), 0.0, 1.0);
              // Taper disk slightly thicker near center band, sleeker at outer tips (just like reference!)
              float localH = diskThick * (0.55 + 0.55 * (1.0 - rNorm * 0.65));
              if (abs(pos.y) < localH * 2.2) {
                float vProf = exp(-pow(pos.y / max(localH * 0.58, 0.004), 2.0));
                vec4 disk = evalAccretionDisk(pos, vel, rs, rIn, rOut);
                float stepAlpha = clamp(disk.a * vProf * dt * 2.45, 0.0, 0.85);
                if (stepAlpha > 0.001) {
                  accumCol += transmittance * (disk.rgb * vProf * dt * 2.25);
                  transmittance *= (1.0 - stepAlpha);
                  if (transmittance < 0.015) break;
                }
              }
            }

            // Exact midplane crossing boost for crisp luminous equatorial core line
            if (prevPos.y * pos.y <= 0.0) {
              float frac = abs(prevPos.y) / max(abs(prevPos.y - pos.y), 1e-5);
              vec3 hit = mix(prevPos, pos, frac);
              vec4 disk = evalAccretionDisk(hit, vel, rs, rIn, rOut);
              if (disk.a > 0.001) {
                accumCol += transmittance * disk.rgb * 0.52;
                transmittance *= (1.0 - disk.a * 0.45);
                if (transmittance < 0.015) break;
              }
            }
          }

          // Uniform luminous Einstein photon ring strictly outside the pure circular pitch-black shadow
          if (!hitHorizon) {
            float pRingClamped = min(photonGlow, 2.1);
            vec3 pCol = mix(vec3(1.0, 0.84, 0.58), vec3(0.96, 0.98, 1.0), clamp(uPinch * 0.7 + pRingClamped * 0.25, 0.0, 1.0));
            accumCol += transmittance * pCol * pRingClamped * 0.40;
            accumCol += transmittance * sampleSpace(vel, uBgWarmth);
          }

          // Compact pre-detonation singularity pinch pinpoint
          if (uPinch > 0.01) {
            float dC = length(uv);
            float pinchCore = exp(-dC * dC * mix(220.0, 520.0, uPinch)) * pow(uPinch, 1.7) * 3.0;
            accumCol += vec3(1.0, 0.96, 0.88) * pinchCore;
          }
        } else {
          accumCol = sampleSpace(rd, uBgWarmth);
        }

        // Subtle vignette + ACES Filmic Tone Mapping + sRGB Gamma
        float vig = 1.0 - smoothstep(0.62, 1.42, length(uvRaw * vec2(0.84, 1.05)));
        accumCol *= (0.90 + 0.10 * vig);
        vec3 mapped = acesFilm(accumCol);
        mapped = pow(mapped, vec3(1.0 / 2.2));
        gl_FragColor = vec4(mapped, 1.0);
      }
    `

    const compile = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('AstroGL shader error:', gl.getShaderInfoLog(s))
        return null
      }
      return s
    }
    const vs = compile(gl.VERTEX_SHADER, vertSrc)
    const fs = compile(gl.FRAGMENT_SHADER, fragSrc)
    if (!vs || !fs) { astroGLSingleton = false; return false }

    const prog = gl.createProgram()
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('AstroGL link error:', gl.getProgramInfoLog(prog))
      astroGLSingleton = false
      return false
    }

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(prog, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
    gl.useProgram(prog)

    const locs = {
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uTime: gl.getUniformLocation(prog, 'uTime'),
      uBhScale: gl.getUniformLocation(prog, 'uBhScale'),
      uFeed: gl.getUniformLocation(prog, 'uFeed'),
      uPinch: gl.getUniformLocation(prog, 'uPinch'),
      uBlast: gl.getUniformLocation(prog, 'uBlast'),
      uBgWarmth: gl.getUniformLocation(prog, 'uBgWarmth'),
    }

    astroGLSingleton = {
      canvas: glCanvas,
      render(W, H, uniforms) {
        // Exact 1:1 aspect-ratio-locked internal resolution (guarantees mathematically PERFECT circles at any viewport size!)
        const scale = Math.min(1, 760 / Math.max(1, W, H))
        const targetW = Math.max(2, Math.round(W * scale))
        const targetH = Math.max(2, Math.round(H * scale))
        if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
          glCanvas.width = targetW
          glCanvas.height = targetH
        }
        gl.viewport(0, 0, targetW, targetH)
        gl.useProgram(prog)
        gl.uniform2f(locs.uRes, targetW, targetH)
        gl.uniform1f(locs.uTime, uniforms.time)
        gl.uniform1f(locs.uBhScale, uniforms.bhScale)
        gl.uniform1f(locs.uFeed, uniforms.feed)
        gl.uniform1f(locs.uPinch, uniforms.pinch)
        gl.uniform1f(locs.uBlast, uniforms.blast)
        gl.uniform1f(locs.uBgWarmth, uniforms.bgWarmth)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        return glCanvas
      },
    }
    return astroGLSingleton
  } catch (e) {
    console.warn('AstroGL init failed, using 2D fallback:', e)
    astroGLSingleton = false
    return false
  }
}

// ============================================================
// SCHEME B (6.40s NATIVE 1.0x REALISTIC ASTROPHYSICAL BLACK HOLE + VOLUMETRIC SUPERNOVA):
//   0.00 - 1.05s: Full 1.05s agonized strain buildup (exact user-approved intro!)
//   1.05 - 2.45s: 780 ultra-fine widely-dispersed poop particles + wet mist (exact user-approved scatter!)
//   2.20 - 4.82s: Real WebGL Schwarzschild ray-traced Gargantua black hole + 3D Keplerian orbital capture
//                 (curved tidal ribbons, depth-sorted shadow occlusion, clean event-horizon consumption!)
//   4.82 - 6.40s: Full 1.58s GLSL volumetric Sedov-Taylor supernova fireball + bipolar jets + 420 ballistic
//                 cooling ejecta sparks smoothly cross-fading into the clean post-deletion UI!
// ============================================================
function buildSchemeB(W, H, session) {
  const cx = W * 0.5
  const cy = H * 0.50
  const maxSpread = Math.hypot(W, H) * 0.64
  const tilt = -0.305 // Exact coplanar match to GLSL +0.305 Y-up diagonal Interstellar tilt!
  const cosT = Math.cos(tilt), sinT = Math.sin(tilt)
  const cosNT = Math.cos(-tilt), sinNT = Math.sin(-tilt)

  const realisticTones = [
    [148, 86, 38], [116, 62, 24], [176, 114, 48],
    [94, 52, 19], [134, 110, 40], [194, 134, 58], [76, 42, 18],
  ]
  const particles = []
  for (let i = 0; i < 780; i++) {
    const h1 = Math.sin(i * 12.9898 + 78.233) * 43758.5453; const r1 = h1 - Math.floor(h1)
    const h2 = Math.sin(i * 93.9898 + 19.13) * 28461.1234; const r2 = h2 - Math.floor(h2)
    const h3 = Math.sin(i * 45.164 + 63.726) * 19384.612; const r3 = h3 - Math.floor(h3)
    const h4 = Math.sin(i * 71.312 + 11.829) * 31942.731; const r4 = h4 - Math.floor(h4)

    const ang = r1 * Math.PI * 2
    const dist = 36 + Math.pow(r2, 0.52) * maxSpread
    particles.push({
      ang,
      dist,
      vx: Math.cos(ang) * dist,
      vy: Math.sin(ang) * dist * 0.78 + (r3 - 0.42) * 85,
      size: i < 260 ? (1.0 + r3 * 1.35) : i < 670 ? (1.65 + r3 * 2.0) : (2.9 + r3 * 2.6),
      isMist: i >= 720,
      col: realisticTones[i % realisticTones.length],
      orbitSpeed: 1.15 + r3 * 2.15,
      pullDelay: r2 * 0.24, // Staggered gravitational capture waves!
      diskPlaneY: (r4 - 0.5) * 0.16, // Slight 3D thickness around accretion midplane
    })
  }

  // 540 crisp flat-2D stylized cartoon burst particles, dust puffs & comic sparkles (4.82s -> 6.40s)
  // Matches the exact crisp flat aesthetic of the intro diarrhea burst — ZERO muddy CGI rim-lit glow!
  const burstPalette = [
    '#FFF7D6', '#FDE047', '#FACC15', '#FB923C', '#F97316',
    '#F87171', '#EAB308', '#D97706', '#FDBA74', '#FEF08A',
  ]
  const ejecta = []
  for (let i = 0; i < 540; i++) {
    const h1 = Math.sin(i * 19.317 + 41.7) * 43758.5453; const r1 = h1 - Math.floor(h1)
    const h2 = Math.sin(i * 83.112 + 7.91) * 29831.412; const r2 = h2 - Math.floor(h2)
    const h3 = Math.sin(i * 37.913 + 53.2) * 18293.881; const r3 = h3 - Math.floor(h3)
    const ang = r1 * Math.PI * 2
    const dist = 42 + Math.pow(r2, 0.56) * (maxSpread * 1.12)
    // 3 crisp flat cartoon particle archetypes: fine dots, stylized flat smoke puffs, crisp 4-pt sparkles
    const kind = i < 395 ? 'dot' : i < 475 ? 'puff' : 'sparkle'
    ejecta.push({
      ang,
      vx: Math.cos(ang) * dist,
      vy: Math.sin(ang) * dist * 0.82,
      drag: kind === 'puff' ? (2.6 + r3 * 1.1) : (1.75 + r3 * 1.55),
      size: kind === 'puff' ? (7 + r3 * 14) : kind === 'sparkle' ? (5 + r3 * 8) : (1.1 + r3 * 2.5),
      kind,
      color: burstPalette[i % burstPalette.length],
      rot: r3 * Math.PI * 2,
      rotSpeed: (r2 - 0.5) * 4.2,
      delay: r3 * 0.06,
      phase: i * 1.73,
    })
  }

  // Cartoon comic cloud puffs right around the flat starburst core (stylized flat cel circles!)
  const corePuffs = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2 + (i % 2) * 0.14
    return {
      ang: a,
      reach: 48 + (i % 3) * 32,
      r0: 14 + (i % 4) * 7,
      col: i % 3 === 0 ? '#FEF08A' : i % 3 === 1 ? '#FB923C' : '#F97316',
    }
  })

  const astroGL = getAstroGL()

  // Helper: draw crisp flat-2D cartoon starburst polygon (zero edge-glow, clean comic/Kurzgesagt style!)
  function drawFlatStarburst(ctx, x, y, spikes, outerR, innerR, rot, fillCol, strokeCol, lineW) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    ctx.beginPath()
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes
      const rad = i % 2 === 0 ? outerR * (0.86 + 0.24 * Math.sin(i * 2.3)) : innerR
      const px = Math.cos(a) * rad
      const py = Math.sin(a) * rad
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = fillCol
    ctx.fill()
    if (strokeCol && lineW > 0) {
      ctx.strokeStyle = strokeCol
      ctx.lineWidth = lineW
      ctx.lineJoin = 'round'
      ctx.stroke()
    }
    ctx.restore()
  }

  // Helper: evaluate a particle's exact smooth 3D Keplerian spiral capture position at local progress u in [0, 1]
  function evalKeplerPos(pt, sx, sy, u, bhHorizonPx) {
    const dx = sx - cx
    const dy = sy - cy
    // Rotate into black hole's exact near-horizontal Interstellar frame
    const lx0 = dx * cosNT - dy * sinNT
    const ly0 = dx * sinNT + dy * cosNT
    const r0 = Math.max(12, Math.hypot(lx0, ly0))
    const a0 = Math.atan2(ly0, lx0)

    // Accelerating radial infall + Keplerian angular momentum conservation
    const radCurve = Math.pow(u, 1.55)
    const r = lerp(r0, bhHorizonPx * 0.72, radCurve)
    const theta = a0 + (1.25 + pt.orbitSpeed * 0.72) * Math.pow(u, 1.72) * 4.6

    // Smoothly flatten particle into the dead-center thin horizontal Interstellar equatorial plane (incl ~ 0.065)
    const flatten = smoothstep(clamp(u * 2.25, 0, 1))
    const incl = lerp(1.0, 0.065 + pt.diskPlaneY * 0.16, flatten)

    const lx = Math.cos(theta) * r
    const ly = Math.sin(theta) * r * incl
    const depth = Math.sin(theta)

    const x = cx + lx * cosT - ly * sinT
    const y = cy + lx * sinT + ly * cosT
    return { x, y, r, lx, ly, depth, dScreen: Math.hypot(lx, ly) }
  }

  return (ctx, p, t, _isLight) => {
    const elapsed = p * 6.40 // Exact 6.40s native 1.0x timeline!
    // 100% OPAQUE throughout [0.16s .. 5.42s] -> smooth 0.98s cross-fade reveal [5.42s .. 6.40s]!
    const stageIn = smoothstep(clamp(elapsed / 0.16, 0, 1))
    const stageOut = 1 - smoothstep(clamp((elapsed - 5.42) / 0.98, 0, 1))
    const alpha = stageIn * stageOut

    // Compute physical shader uniforms synced to the exact 6.40s audio & particle cues
    let bhScale = 0
    let feed = 0
    let pinch = 0
    let blast = 0

    if (elapsed >= 2.20 && elapsed < 4.84) {
      const grow = smoothstep(clamp((elapsed - 2.20) / 0.85, 0, 1))
      feed = smoothstep(clamp((elapsed - 2.65) / 1.45, 0, 1))
      pinch = smoothstep(clamp((elapsed - 4.46) / 0.36, 0, 1))
      // Rapid critical collapse pinch right before core bounce at 4.82s
      const collapse = 1 - smoothstep(clamp((elapsed - 4.54) / 0.29, 0, 1)) * 0.84
      bhScale = grow * (1.0 + feed * 0.10) * collapse
    }
    if (elapsed >= 4.82) {
      blast = clamp((elapsed - 4.82) / 1.58, 0, 1)
    }
    const bgWarmth = elapsed < 1.2 ? (1 - smoothstep(clamp((elapsed - 0.95) / 0.45, 0, 1))) * 0.85 : 0.0

    // Subtle physical camera rumble on diarrhea blast, tidal pinch & supernova shockwave
    let shake = 0
    if (elapsed >= 1.04 && elapsed < 1.80) shake = (1 - (elapsed - 1.04) / 0.76) * 9.5
    if (elapsed >= 3.20 && elapsed < 4.82) shake = Math.max(shake, Math.pow((elapsed - 3.20) / 1.62, 1.8) * 3.4)
    if (elapsed >= 4.82 && elapsed < 5.65) shake = Math.max(shake, Math.pow(1 - (elapsed - 4.82) / 0.83, 1.4) * 12.5)

    ctx.save()
    ctx.globalAlpha = alpha
    if (shake > 0.15) ctx.translate(Math.sin(t * 95) * shake, Math.cos(t * 82) * shake * 0.85)

    // 1. RENDER REAL WEBGL SCHWARZSCHILD BLACK HOLE + LENSED SPACE + VOLUMETRIC SUPERNOVA!
    if (astroGL) {
      const glImg = astroGL.render(W, H, {
        time: elapsed,
        bhScale,
        feed,
        pinch,
        blast,
        bgWarmth,
      })
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      // Aspect-ratio-exact camera-shake padding so the round black hole NEVER stretches into an ellipse!
      const padX = 16
      const padY = padX * (H / Math.max(1, W))
      ctx.drawImage(glImg, -padX, -padY, W + padX * 2, H + padY * 2)
    } else {
      // Safe 2D obsidian fallback if WebGL is unavailable
      const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, Math.max(W, H) * 0.80)
      bg.addColorStop(0, '#130D0D')
      bg.addColorStop(0.55, '#070810')
      bg.addColorStop(1, '#020308')
      ctx.fillStyle = bg
      ctx.fillRect(-14, -14, W + 28, H + 28)
    }

    // ---------------------------------------------------------
    // PHASE 1 (0.00s -> 1.05s): 1.05s CRYSTAL-CLEAR AGONIZED STRAIN BUILDUP (UNCHANGED — USER APPROVED!)
    // ---------------------------------------------------------
    if (elapsed < 1.06) {
      const bp = elapsed / 1.05
      const aura = ctx.createRadialGradient(cx, cy, 10, cx, cy, 120 + bp * 110)
      aura.addColorStop(0, `rgba(239, 68, 68, ${(0.18 + bp * 0.45).toFixed(3)})`)
      aura.addColorStop(1, 'rgba(239, 68, 68, 0)')
      ctx.fillStyle = aura
      ctx.beginPath(); ctx.arc(cx, cy, 230, 0, Math.PI * 2); ctx.fill()

      for (let r = 0; r < 3; r++) {
        const rp = (bp * 2.4 + r * 0.33) % 1
        ctx.strokeStyle = `rgba(249, 115, 22, ${((1 - rp) * 0.52).toFixed(3)})`
        ctx.lineWidth = 2.5
        ctx.beginPath(); ctx.arc(cx, cy, 52 + rp * 135, 0, Math.PI * 2); ctx.stroke()
      }

      const trem = (1.2 + bp * 9.5)
      const swellX = 1.65 + bp * 0.56 + Math.sin(t * 36) * 0.05
      const swellY = 1.65 + bp * 0.30 - Math.sin(t * 36) * 0.04
      ctx.save()
      ctx.translate(cx + Math.sin(t * 72) * trem, cy + 56 + Math.cos(t * 60) * trem * 0.5)
      ctx.scale(swellX, swellY)
      drawCartoonPoop(ctx, bp > 0.35 ? 'hot' : session.tone, 'agony', t)
      ctx.restore()

      const bParts = []
      if (session.descendants > 0) bParts.push(`${session.descendants} 个子智能体`)
      if (session.scratchFiles > 0) bParts.push(`${session.scratchFiles} 个临时文件`)
      if (parseSizeMetric(session.scratchSize).val > 0) bParts.push(session.scratchSize)
      ctx.fillStyle = '#F8FAFC'
      ctx.font = 'bold 13px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(`正在粉碎会话「${session.title}」${bParts.length ? ' · ' + bParts.join(' · ') : ''}`, cx, cy - 118)
      ctx.fillStyle = '#FCA5A5'
      ctx.font = 'bold 12px ui-monospace, monospace'
      ctx.fillText(`腹压临界 ${Math.min(999, Math.round(110 + bp * 889))}% · 即将核裂变…`, cx, cy + 108)
    }

    // ---------------------------------------------------------
    // PHASE 2 & 3 (1.05s -> 4.82s): 780 FINE POOP SCATTER -> 3D KEPLERIAN GRAVITATIONAL CAPTURE!
    // ---------------------------------------------------------
    if (elapsed >= 1.05 && elapsed < 4.84) {
      const blastT = elapsed - 1.05

      // Volumetric wet mist bloom during initial scatter (1.05s -> 2.65s)
      if (elapsed < 2.68) {
        const mp = clamp(blastT / 1.60, 0, 1)
        const mist = ctx.createRadialGradient(cx, cy, 4, cx, cy, 64 + easeOutCubic(mp) * maxSpread * 0.78)
        mist.addColorStop(0, `rgba(134, 76, 30, ${((1 - mp) * 0.42).toFixed(3)})`)
        mist.addColorStop(0.55, `rgba(98, 56, 24, ${((1 - mp) * 0.22).toFixed(3)})`)
        mist.addColorStop(1, 'rgba(60, 34, 14, 0)')
        ctx.fillStyle = mist
        ctx.beginPath(); ctx.arc(cx, cy, maxSpread * 0.85, 0, Math.PI * 2); ctx.fill()
      }

      // Match exact projected circular Schwarzschild shadow radius (rs=0.280, b_crit=0.728, D=12, fov=2.02)
      const bhShadowPx = H * 0.123 * Math.max(0.08, bhScale)
      const bhHorizonPx = bhShadowPx * 0.84
      const globalPull = clamp((elapsed - 2.40) / 2.24, 0, 1)

      // Render all 780 fine particles with smooth Keplerian curved tidal filaments & strict shadow occlusion!
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i]
        const drag = 1 - Math.exp(-blastT * 2.15)
        const sx = cx + pt.vx * drag
        const sy = cy + pt.vy * drag + Math.min(blastT, 1.5) * Math.min(blastT, 1.5) * 14

        const lp = smoothstep(clamp((globalPull - pt.pullDelay) / Math.max(0.14, 1 - pt.pullDelay), 0, 1))
        if (lp >= 0.985) continue // Consumed cleanly inside the event horizon!

        if (lp <= 0.002) {
          // Pure user-approved scatter phase (1.05s -> ~2.45s)
          if (pt.isMist) {
            ctx.fillStyle = `rgba(${pt.col[0]},${pt.col[1]},${pt.col[2]},${(alpha * 0.15).toFixed(3)})`
            ctx.beginPath(); ctx.arc(sx, sy, pt.size * 4.8, 0, Math.PI * 2); ctx.fill()
          } else {
            ctx.fillStyle = `rgba(${pt.col[0]},${pt.col[1]},${pt.col[2]},${(alpha * 0.86).toFixed(3)})`
            ctx.beginPath(); ctx.arc(sx, sy, pt.size, 0, Math.PI * 2); ctx.fill()
          }
          continue
        }

        const cur = evalKeplerPos(pt, sx, sy, lp, bhHorizonPx)

        // Strict Event-Horizon consumption: particle disappears INSIDE the black void — NEVER overlays spiky yellow sticks on the center!
        if (cur.r <= bhHorizonPx * 1.06) continue

        // Strict 3D Shadow Occlusion: far-side orbital pass behind the pitch-black shadow is cleanly eclipsed!
        if (cur.depth < 0 && cur.dScreen < bhShadowPx * 1.04) continue

        // Tidal heating increases smoothly as particle falls into the inner accretion disk
        const prox = clamp(1 - (cur.r - bhHorizonPx) / Math.max(60, bhShadowPx * 2.65), 0, 1)
        const heat = smoothstep(prox)

        // Subtle Doppler tint: approaching left side (lx < 0) hotter white-gold; receding right side (lx > 0) deeper molten orange
        const doppBoost = clamp(1.0 - (cur.lx / Math.max(80, bhShadowPx * 2.4)) * 0.35, 0.62, 1.32)

        // Realistic blackbody temperature transition: earthy brown debris -> smoldering crimson -> molten amber -> white-gold plasma!
        let cr, cg, cb
        if (heat < 0.45) {
          const k = heat / 0.45
          cr = Math.round(lerp(pt.col[0], 218, k))
          cg = Math.round(lerp(pt.col[1], 88, k))
          cb = Math.round(lerp(pt.col[2], 24, k))
        } else {
          const k = (heat - 0.45) / 0.55
          cr = Math.round(lerp(218, 255, k))
          cg = Math.round(lerp(88, Math.min(248, 224 * doppBoost), k))
          cb = Math.round(lerp(24, Math.min(235, 162 * doppBoost), k))
        }

        // Fade out gently right as it plunges across the horizon rim so disappearance is silk-smooth
        const horizonFade = smoothstep(clamp((cur.r - bhHorizonPx * 1.06) / Math.max(12, bhHorizonPx * 0.48), 0, 1))

        if (pt.isMist) {
          ctx.fillStyle = `rgba(${cr},${cg},${cb},${(alpha * 0.14 * (1 - lp) * horizonFade).toFixed(3)})`
          ctx.beginPath(); ctx.arc(cur.x, cur.y, pt.size * 4.4 * (1 - lp * 0.4), 0, Math.PI * 2); ctx.fill()
          continue
        }

        // Draw curved 3-segment Keplerian tidal filament ribbon (tapered, delicate, zero blunt toothpicks!)
        if (lp > 0.08 && i % 2 === 0) {
          const du = 0.015 + heat * 0.014
          const p1 = evalKeplerPos(pt, sx, sy, Math.max(0, lp - du), bhHorizonPx)
          const p2 = evalKeplerPos(pt, sx, sy, Math.max(0, lp - du * 2.2), bhHorizonPx)
          const p3 = evalKeplerPos(pt, sx, sy, Math.max(0, lp - du * 3.5), bhHorizonPx)
          const trailAlpha = alpha * horizonFade * (0.28 + heat * 0.52) * Math.min(1.15, doppBoost)

          ctx.save()
          if (heat > 0.35) ctx.globalCompositeOperation = 'lighter'
          ctx.lineCap = 'round'
          // Head segment (brightest, razor-thin)
          ctx.strokeStyle = `rgba(${cr},${cg},${cb},${(trailAlpha * 0.85).toFixed(3)})`
          ctx.lineWidth = Math.max(0.65, pt.size * (0.68 - heat * 0.25))
          ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(cur.x, cur.y); ctx.stroke()
          // Mid tapered segment
          ctx.strokeStyle = `rgba(${cr},${Math.round(cg * 0.82)},${Math.round(cb * 0.65)},${(trailAlpha * 0.42).toFixed(3)})`
          ctx.lineWidth = Math.max(0.45, pt.size * 0.42)
          ctx.beginPath(); ctx.moveTo(p2.x, p2.y); ctx.lineTo(p1.x, p1.y); ctx.stroke()
          // Wispy tail segment
          ctx.strokeStyle = `rgba(${Math.round(cr * 0.9)},${Math.round(cg * 0.55)},${Math.round(cb * 0.3)},${(trailAlpha * 0.16).toFixed(3)})`
          ctx.lineWidth = 0.4
          ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p2.x, p2.y); ctx.stroke()
          ctx.restore()
        }

        // Particle glowing core head
        const rad = Math.max(0.75, pt.size * (1 - lp * 0.52))
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${(alpha * horizonFade * (0.86 - lp * 0.12)).toFixed(3)})`
        ctx.beginPath(); ctx.arc(cur.x, cur.y, rad, 0, Math.PI * 2); ctx.fill()
      }
    }

    // ---------------------------------------------------------
    // PHASE 4 (4.82s -> 6.40s): FLAT-2D STYLIZED + CARTOONIZED SLOW-MO BURST!
    //   Matches the exact crisp flat aesthetic of the intro diarrhea burst — ZERO muddy CGI fireball,
    //   ZERO edge-lit glowing halo! Clean flat comic starburst, cel-shaded puffs, crisp shock rings & 540 flat particles!
    // ---------------------------------------------------------
    if (elapsed >= 4.82) {
      const dtBlast = elapsed - 4.82
      const dp = clamp(dtBlast / 1.58, 0, 1)

      // 1. Clean flat 2D expanding shockwave rings (flat crisp vector strokes, no hazy rim reflection!)
      for (let ring = 0; ring < 2; ring++) {
        const rp = clamp((dp - ring * 0.06) / 0.72, 0, 1)
        if (rp <= 0 || rp >= 1) continue
        const rFade = (1 - smoothstep(clamp((rp - 0.25) / 0.75, 0, 1)))
        ctx.save()
        ctx.strokeStyle = ring === 0 ? '#FDE047' : '#FB923C'
        ctx.globalAlpha = alpha * rFade * (ring === 0 ? 0.82 : 0.62)
        ctx.lineWidth = (ring === 0 ? 7.5 : 4.0) * (1 - rp * 0.75)
        ctx.beginPath()
        ctx.arc(cx, cy, 18 + easeOutCubic(rp) * maxSpread * (ring === 0 ? 0.72 : 0.54), 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 2. Stylized flat cartoon cel-shaded cloud puffs expanding from center (0.00 -> 0.58 of burst)
      if (dp < 0.62) {
        const cp = clamp(dp / 0.62, 0, 1)
        const cFade = 1 - smoothstep(clamp((cp - 0.35) / 0.65, 0, 1))
        ctx.save()
        for (let i = 0; i < corePuffs.length; i++) {
          const pf = corePuffs[i]
          const dist = easeOutCubic(cp) * pf.reach * 1.45
          const px = cx + Math.cos(pf.ang) * dist
          const py = cy + Math.sin(pf.ang) * dist * 0.88
          const rad = pf.r0 * (0.45 + easeOutCubic(cp) * 1.05) * (1 - cp * 0.45)
          if (rad < 1) continue
          ctx.globalAlpha = alpha * cFade * 0.88
          ctx.fillStyle = pf.col
          ctx.beginPath()
          ctx.arc(px, py, rad, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }

      // 3. Punchy flat-2D layered cartoon comic starburst pop (0.00 -> 0.46 of burst, crisp cel-shaded!)
      if (dp < 0.48) {
        const sp = clamp(dp / 0.48, 0, 1)
        const popScale = sp < 0.22 ? easeOutBack(sp / 0.22, 1.35) : (1.0 - smoothstep((sp - 0.22) / 0.78) * 0.35)
        const sFade = 1 - smoothstep(clamp((sp - 0.42) / 0.58, 0, 1))
        ctx.save()
        ctx.globalAlpha = alpha * sFade
        // Outer fiery coral-orange flat cartoon starburst with crisp dark outline
        drawFlatStarburst(ctx, cx, cy, 13, 132 * popScale, 58 * popScale, sp * 0.25, '#F97316', '#431407', 3.5)
        // Mid bright solar-yellow flat cartoon starburst
        drawFlatStarburst(ctx, cx, cy, 11, 96 * popScale, 42 * popScale, -sp * 0.18 + 0.2, '#FACC15', null, 0)
        // Inner crisp cream-white flat comic core
        drawFlatStarburst(ctx, cx, cy, 9, 56 * popScale, 25 * popScale, sp * 0.32, '#FFFBEB', null, 0)
        ctx.restore()
      }

      // 4. 540 Crisp flat-2D scattered particles, flat cartoon smoke puffs & stylized 4-point sparkles!
      //    (Exact same flat crisp visual language as the intro diarrhea dispersion, slowly fading in 1.58s!)
      for (let i = 0; i < ejecta.length; i++) {
        const ej = ejecta[i]
        const localT = Math.max(0, dtBlast - ej.delay)
        if (localT <= 0) continue

        const dragFactor = 1 - Math.exp(-localT * ej.drag)
        const x = cx + ej.vx * dragFactor
        const y = cy + ej.vy * dragFactor + Math.min(localT, 1.2) * Math.min(localT, 1.2) * 8
        const fadeOut = 1 - smoothstep(clamp((dp - 0.54) / 0.46, 0, 1))
        const pAlpha = alpha * fadeOut
        if (pAlpha < 0.015) continue

        if (ej.kind === 'dot') {
          // Crisp flat particle dot (matches intro particle explosion!)
          ctx.fillStyle = ej.color
          ctx.globalAlpha = pAlpha * 0.92
          ctx.beginPath()
          ctx.arc(x, y, ej.size * (1 - dp * 0.28), 0, Math.PI * 2)
          ctx.fill()
        } else if (ej.kind === 'puff') {
          // Flat soft stylized cartoon dust puff (no glossy gradient, clean flat fill)
          ctx.fillStyle = ej.color
          ctx.globalAlpha = pAlpha * 0.22 * (1 - dp * 0.55)
          ctx.beginPath()
          ctx.arc(x, y, ej.size * (0.7 + dp * 0.65), 0, Math.PI * 2)
          ctx.fill()
        } else {
          // Crisp flat 4-point cartoon comic sparkle!
          const tw = 0.55 + 0.45 * Math.sin(t * 14 + ej.phase)
          drawSparkle(ctx, x, y, ej.size * (1 - dp * 0.35), ej.rot + dp * ej.rotSpeed, pAlpha * tw * 0.95)
        }
      }

      // Quick crisp flat flash right at the pop frame (4.82s -> 4.98s, brief comic impact beat!)
      if (dtBlast < 0.16) {
        const fp = 1 - dtBlast / 0.16
        ctx.save()
        ctx.fillStyle = '#FFFBEB'
        ctx.globalAlpha = fp * fp * 0.55
        ctx.fillRect(-14, -14, W + 28, H + 28)
        ctx.restore()
      }
    }

    ctx.restore()
  }
}

// ============================================================
// SCHEME C (5.80s NATIVE 1.0x FULL-WINDOW POWERWASH — COVERS & WASHES *BOTH* SIDEBAR + CHAT!):
//   0.00 - 0.65s: 100% OPAQUE mud & squashed poops splat over the ENTIRE window (x = 0..W, sidebar + chat!).
//                 Behind the 100% opaque mud, the deleted session is seamlessly removed from the DOM!
//   0.68 - 4.65s: Yellow industrial PowerWash wand sweeps 5 full-width Z-pattern passes from x = 0 to W,
//                 erasing mud in real time via destination-out to physically UNCOVER the clean sidebar & new chat!
//   4.65 - 5.80s: Crystal-clear glass shine sweep + sliding water beads across entire window + smooth dissolve!
// ============================================================
function buildSchemeC(W, H, session) {
  const dirt = document.createElement('canvas')
  dirt.width = W
  dirt.height = H
  const dctx = dirt.getContext('2d')

  // 100% OPAQUE mud base covering BOTH left sidebar session list AND right conversation content (x = 0 .. W)!
  dctx.fillStyle = '#4A2911'
  dctx.fillRect(0, 0, W, H)

  // Rich layered organic brown mud splats & drips across the ENTIRE window (0 .. W)
  const mudCols = ['#723F1A', '#995A2A', '#5C3112', '#844B20', '#633716', '#7A541C', '#6B8E23']
  for (let i = 0; i < 240; i++) {
    const h1 = Math.sin(i * 17.3 + 4.1) * 43758.5; const rx = h1 - Math.floor(h1)
    const h2 = Math.sin(i * 41.7 + 9.2) * 29183.3; const ry = h2 - Math.floor(h2)
    const h3 = Math.sin(i * 83.1 + 1.9) * 18293.7; const rr = h3 - Math.floor(h3)
    const bx = rx * W
    const by = ry * H
    dctx.fillStyle = mudCols[i % mudCols.length]
    dctx.globalAlpha = 0.72 + rr * 0.28
    dctx.beginPath(); dctx.ellipse(bx, by, 18 + rr * 56, 12 + rr * 38, rr * Math.PI, 0, Math.PI * 2); dctx.fill()
    if (i % 4 === 0) {
      dctx.beginPath(); dctx.roundRect(bx - 6, by, 12, 40 + rr * 82, 6); dctx.fill()
    }
  }
  dctx.globalAlpha = 1

  // Stuck panicking poops squashed across BOTH sidebar & chat areas!
  const stuckCoords = [
    [0.12, 0.28], [0.16, 0.68], [0.38, 0.24], [0.54, 0.56],
    [0.74, 0.26], [0.84, 0.66], [0.46, 0.80], [0.68, 0.48],
  ]
  stuckCoords.forEach(([fx, fy], k) => {
    dctx.save()
    dctx.translate(W * fx, H * fy)
    dctx.rotate((k % 2 === 0 ? 1 : -1) * 0.18)
    dctx.scale(0.68, 0.68)
    drawCartoonPoop(dctx, k === 0 ? session.tone : ['brown', 'gold', 'hot', 'cosmic'][k % 4], 'panic', 0)
    dctx.restore()
  })

  // Intelligently read ALL active items from Fig. 1 modal (title, subagents, scratch files, MB, chat poops)
  // and scatter them at randomized non-overlapping positions across BOTH sidebar & chat with auto-fitted pill widths!
  const dynTags = buildDeletionMetrics(session)
  const placedTags = []
  dctx.font = 'bold 11.5px ui-monospace, sans-serif'
  dynTags.forEach((tag, _idx) => {
    const textW = Math.ceil(dctx.measureText(tag.label).width)
    const pillW = Math.max(82, textW + 24)
    const pillH = 30
    const minX = Math.max(pillW * 0.58, W * 0.09)
    const maxX = Math.min(W - pillW * 0.58, W * 0.91)
    const minY = H * 0.13
    const maxY = H * 0.80

    // Rejection-sample a clean non-overlapping random spot (fresh random layout every deletion!)
    let chosenX = minX + Math.random() * Math.max(10, maxX - minX)
    let chosenY = minY + Math.random() * Math.max(10, maxY - minY)
    let bestScore = -1
    for (let attempt = 0; attempt < 42; attempt++) {
      // Spread gently across left-to-right zones with full randomness inside each candidate
      const candX = minX + Math.random() * Math.max(10, maxX - minX)
      const candY = minY + Math.random() * Math.max(10, maxY - minY)
      let minDist = 1e9
      for (const p of placedTags) {
        const dx = Math.abs(candX - p.x) - (pillW + p.w) * 0.55
        const dy = Math.abs(candY - p.y) - (pillH + p.h) * 0.72
        const sep = Math.max(dx, dy)
        minDist = Math.min(minDist, sep)
      }
      // Also avoid landing right on top of the stuck cartoon poops
      for (const [fx, fy] of stuckCoords) {
        const dPoop = Math.hypot(candX - W * fx, candY - H * fy) - 52
        minDist = Math.min(minDist, dPoop)
      }
      if (minDist > 16) {
        chosenX = candX; chosenY = candY; bestScore = minDist
        break
      }
      if (minDist > bestScore) {
        bestScore = minDist; chosenX = candX; chosenY = candY
      }
    }
    placedTags.push({ x: chosenX, y: chosenY, w: pillW, h: pillH })

    const rot = (Math.random() - 0.5) * 0.24
    dctx.save()
    dctx.translate(chosenX, chosenY)
    dctx.rotate(rot)
    dctx.fillStyle = tag.isTitle ? '#EFF6FF' : '#FEF3C7'
    dctx.strokeStyle = tag.isTitle ? '#1D4ED8' : C.poopInk
    dctx.lineWidth = 3
    dctx.beginPath(); dctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 8); dctx.fill(); dctx.stroke()
    dctx.fillStyle = tag.isTitle ? '#1E3A8A' : C.poopInk
    dctx.font = 'bold 11.5px ui-monospace, sans-serif'
    dctx.textAlign = 'center'; dctx.textBaseline = 'middle'
    dctx.fillText(tag.label, 0, 1)
    dctx.restore()
  })

  // 5 full-window overlapping Z-pattern sweeps from far-left of sidebar (x = -40) to far-right of chat (x = W + 40)!
  const waypoints = [
    [-45, H * 0.09],
    [W + 45, H * 0.11],
    [-45, H * 0.30],
    [W + 45, H * 0.32],
    [-45, H * 0.51],
    [W + 45, H * 0.53],
    [-45, H * 0.72],
    [W + 45, H * 0.74],
    [-45, H * 0.92],
    [W + 45, H * 0.94],
  ]
  let lastHitX = null, lastHitY = null

  const beads = Array.from({ length: 34 }, (_, i) => ({
    x: ((i * 113 + 31) % Math.max(120, W - 40)) + 20,
    y0: ((i * 73) % (H * 0.72)),
    r: 3 + (i % 4) * 1.9,
    spd: 48 + (i % 5) * 22,
  }))

  function sampleJetPos(wp) {
    const segs = waypoints.length - 1
    const f = clamp(wp, 0, 1) * segs
    const idx = Math.min(segs - 1, Math.floor(f))
    const frac = f - idx
    const [x0, y0] = waypoints[idx]
    const [x1, y1] = waypoints[idx + 1]
    return [lerp(x0, x1, frac), lerp(y0, y1, frac)]
  }

  return (ctx, p, t, _isLight) => {
    const elapsed = p * 5.80 // Exact 5.80s native 1.0x unhurried PowerWash pace!
    const splatPop = easeOutBack(clamp(elapsed / 0.22, 0, 1), 1.15)
    const fadeOut = 1 - smoothstep(clamp((elapsed - 5.15) / 0.65, 0, 1))

    let jetX = null, jetY = null
    const isSpraying = elapsed >= 0.68 && elapsed <= 4.72
    if (isSpraying) {
      const wp = clamp((elapsed - 0.68) / 3.96, 0, 1);
      [jetX, jetY] = sampleJetPos(wp)

      // Erase a crisp overlapping full-window fan swath from x = 0 .. W!
      dctx.save()
      dctx.globalCompositeOperation = 'destination-out'
      dctx.lineCap = 'round'
      dctx.lineJoin = 'round'
      const swath = H * 0.255
      if (lastHitX !== null && Math.hypot(jetX - lastHitX, jetY - lastHitY) < W * 0.45) {
        dctx.lineWidth = swath
        dctx.beginPath()
        dctx.moveTo(lastHitX, lastHitY)
        dctx.lineTo(jetX, jetY)
        dctx.stroke()
      }
      dctx.beginPath()
      dctx.arc(jetX, jetY, swath * 0.54, 0, Math.PI * 2)
      dctx.fill()
      dctx.restore()
      lastHitX = jetX; lastHitY = jetY
    }

    ctx.save()
    ctx.globalAlpha = fadeOut

    // Remaining opaque mud layer (wiped cleanly across BOTH sidebar + chat pane!)
    if (elapsed < 4.75) {
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.scale(splatPop, splatPop)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(dirt, 0, 0)
      ctx.restore()
    }

    // High-Pressure Water Jet + Spray Mist + Yellow Industrial Wand sweeping the ENTIRE window!
    if (isSpraying && jetX !== null) {
      const wandOriginX = W * 0.50
      const wandOriginY = H + 38
      const ang = Math.atan2(jetY - wandOriginY, jetX - wandOriginX)
      const nozzleX = lerp(wandOriginX, jetX, 0.30)
      const nozzleY = lerp(wandOriginY, jetY, 0.30)

      ctx.save()
      const perpX = -Math.sin(ang)
      const perpY = Math.cos(ang)
      const jetGrad = ctx.createLinearGradient(nozzleX, nozzleY, jetX, jetY)
      jetGrad.addColorStop(0, 'rgba(224, 242, 254, 0.96)')
      jetGrad.addColorStop(0.55, 'rgba(125, 211, 252, 0.72)')
      jetGrad.addColorStop(1, 'rgba(255, 255, 255, 0.90)')
      ctx.fillStyle = jetGrad
      ctx.beginPath()
      ctx.moveTo(nozzleX + perpX * 4, nozzleY + perpY * 4)
      ctx.lineTo(jetX + perpX * 48, jetY + perpY * 48)
      ctx.lineTo(jetX - perpX * 48, jetY - perpY * 48)
      ctx.lineTo(nozzleX - perpX * 4, nozzleY - perpY * 4)
      ctx.closePath()
      ctx.fill()

      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5
      ctx.beginPath(); ctx.moveTo(nozzleX, nozzleY); ctx.lineTo(jetX, jetY); ctx.stroke()

      // 48 high-velocity splash droplets bursting right off the water-jet contact line!
      for (let s = 0; s < 48; s++) {
        const sa = (s / 48) * Math.PI * 2 + t * 22
        const sd = 10 + ((s * 19 + t * 380) % 82)
        ctx.fillStyle = s % 4 === 0 ? 'rgba(153, 90, 42, 0.65)' : 'rgba(224, 242, 254, 0.92)'
        ctx.beginPath()
        ctx.arc(jetX + Math.cos(sa) * sd, jetY + Math.sin(sa) * sd * 0.82, 2.2 + (s % 4) * 1.4, 0, Math.PI * 2)
        ctx.fill()
      }

      // Yellow industrial PowerWash wand
      ctx.translate(wandOriginX, wandOriginY)
      ctx.rotate(ang)
      const distNoz = Math.hypot(nozzleX - wandOriginX, nozzleY - wandOriginY)
      ctx.fillStyle = '#CBD5E1'; ctx.strokeStyle = C.ink; ctx.lineWidth = 4
      ctx.beginPath(); ctx.roundRect(45, -7, Math.max(20, distNoz - 45), 14, 5); ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#FACC15'
      ctx.beginPath(); ctx.roundRect(-24, -18, 92, 36, 10); ctx.fill(); ctx.stroke()
      ctx.fillStyle = '#1E293B'
      ctx.fillRect(10, -16, 20, 32)
      ctx.fillStyle = '#F59E0B'
      ctx.beginPath(); ctx.roundRect(distNoz - 12, -11, 20, 22, 4); ctx.fill(); ctx.stroke()
      ctx.restore()
    }

    // Phase 3 (4.55s -> 5.80s): Full-window Squeaky-Clean Glass Shine Sweep + Rolling Beads!
    if (elapsed >= 4.55) {
      const sp = clamp((elapsed - 4.55) / 1.15, 0, 1)
      ctx.save()
      const shineX = lerp(-220, W + 220, easeOutCubic(sp))
      const sg = ctx.createLinearGradient(shineX - 110, 0, shineX + 110, 0)
      sg.addColorStop(0, 'rgba(255,255,255,0)')
      sg.addColorStop(0.5, 'rgba(224,242,254,0.44)')
      sg.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = sg
      ctx.beginPath()
      ctx.moveTo(shineX - 70, 0); ctx.lineTo(shineX + 110, 0)
      ctx.lineTo(shineX - 50, H); ctx.lineTo(shineX - 230, H)
      ctx.closePath(); ctx.fill()
      ctx.restore()

      beads.forEach((b) => {
        const by = b.y0 + sp * b.spd
        ctx.fillStyle = 'rgba(186, 230, 253, 0.72)'
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.90)'
        ctx.lineWidth = 1.4
        ctx.beginPath(); ctx.arc(b.x, by, b.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      })

      const sPop = easeOutBack(clamp(sp * 2.2, 0, 1), 1.6)
      drawSparkle(ctx, W * 0.16, H * 0.34, 24 * sPop, sp, 1, '#FFE14A')
      drawSparkle(ctx, W * 0.56, H * 0.28, 28 * sPop, -sp * 1.1, 1, '#38BDF8')
      drawSparkle(ctx, W * 0.80, H * 0.62, 24 * sPop, sp * 1.2, 1, '#FFE14A')
    }

    ctx.restore()
  }
}


export { buildSchemeA, buildSchemeB, buildSchemeC }

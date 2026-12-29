import { useState } from 'react'
import { z } from 'zod'
import css from './visual.module.css'

const dataset = z.object({ label: z.string().optional(), data: z.array(z.number()).max(150) })
const columns = z.object({ labels: z.array(z.union([z.string(), z.number()])).max(150), datasets: z.array(dataset).max(8) })
const chartJs = z.object({
  type: z.string(),
  data: columns,
  options: z.object({ plugins: z.object({ title: z.object({ text: z.string() }).optional() }).optional() }).optional(),
})

const spec = z.object({
  type: z.enum(['bar', 'line', 'pie']),
  title: z.string().max(120).optional(),
  x: z.array(z.union([z.string().max(60), z.number()])).min(1).max(150),
  series: z.array(z.object({ name: z.string().max(60), data: z.array(z.number().min(-1e15).max(1e15)).min(1).max(150) })).min(1).max(8),
})

/** Parse chart data for a completed reply.
 * @param value - JSON with labels and numeric series.
 * @returns Only supported, finite data.
 */
export function chartData(value: string) {
  try {
    const input: unknown = JSON.parse(value)
    const legacy = spec.safeParse(input)
    const chart = legacy.success ? legacy.data : normalizeChart(input)
    if (chart.series.some(s => s.data.length !== chart.x.length)) return
    const first = chart.series[0]
    if (chart.type === 'pie' && (chart.series.length !== 1 || !first || first.data.some(v => v < 0)
      || !first.data.some(v => v > 0))) return
    return chart
  } catch {
    return undefined
  }
}

function normalizeChart(input: unknown) {
  const parsed = chartJs.safeParse(input)
  const source = parsed.success ? parsed.data.data : columns.parse(input)
  const type = parsed.success ? parsed.data.type : z.object({ type: z.string() }).parse(input).type
  return spec.parse({
    type: type === 'doughnut' || type === 'donut' ? 'pie' : type,
    title: parsed.success ? parsed.data.options?.plugins?.title?.text : undefined,
    x: source.labels,
    series: source.datasets.map((item, i) => ({ name: item.label || '#' + String(i + 1), data: item.data })),
  })
}

const palette = ['#5297ed', '#26b490', '#e7a041', '#a47ee5', '#dd6579', '#35b7ce', '#85ae50', '#cf70c0']
function color(i: number) { return palette[i % palette.length] }

/** @param props - Checked data only. @returns Local scalable chart with a focusable legend. */
export function Chart({ data }: { data: z.infer<typeof spec> }) {
  const [hidden, setHidden] = useState<number[]>([])
  const pie = data.type === 'pie'
  const series = data.series.map((s, i) => ({ ...s, i })).filter(s => !hidden.includes(s.i))
  const values = series.flatMap(s => s.data)
  const min = Math.min(0, ...values)
  const max = Math.max(0, ...values)
  const fmt = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4, notation: 'compact' })
  const y = (v: number) => 242 - 208 * (v - min) / (max - min || 1)
  const width = 550 / data.x.length
  const x = (i: number) => 62 + width * (i + 0.5)
  const bar = width * 0.7 / (series.length || 1)
  const labels = pie ? data.x : data.series.map(s => s.name)
  const slices = data.series[0]?.data ?? []
  const total = slices.reduce((a, b) => a + b, 0)
  return <div className={css.chart}>
    {data.title && <strong>{data.title}</strong>}
    <svg viewBox="0 0 640 284" role="img" aria-label={data.title ?? data.type}>
      {pie ? slices.map((value, i) => <circle key={i} cx="320" cy="142" r="87" pathLength="100"
        fill="none" stroke={color(i)} strokeWidth="72" transform="rotate(-90 320 142)"
        strokeDasharray={String(100 * value / total) + ' 100'} strokeDashoffset={-100 * slices.slice(0, i).reduce((a, b) => a + b, 0) / total}>
        <title>{data.x[i]} · {value}</title>
      </circle>) : <>
        {[0, 1, 2, 3, 4].map((part) => {
          const tick = min + part * (max - min || 1) / 4
          return <g key={part}>
            <path d={`M62 ${y(tick)}h550`} stroke="currentColor" opacity=".16" />
            <text x="54" y={y(tick) + 5} textAnchor="end">{fmt.format(tick)}</text>
          </g>
        })}
        {data.x.map((label, i) => i % Math.ceil(data.x.length / 8) === 0 &&
          <text key={i} x={x(i)} y="267" textAnchor="middle">{String(label).slice(0, 8)}</text>)}
        {series.map((s, j) => <g key={s.i} fill={color(s.i)}>
          {data.type === 'line' && <polyline points={s.data.map((v, i) => String(x(i)) + ',' + String(y(v))).join(' ')} fill="none" stroke={color(s.i)} strokeWidth="3" />}
          {s.data.map((v, i) => {
            const tip = <title>{s.name} · {data.x[i]} · {v}</title>
            return data.type === 'line' ? <circle key={i} cx={x(i)} cy={y(v)} r="4">{tip}</circle>
              : <rect key={i} x={x(i) - width * 0.35 + j * bar} y={Math.min(y(0), y(v))}
                width={bar * 0.92} height={Math.abs(y(v) - y(0))} rx="2">{tip}</rect>
          })}
        </g>)}
      </>}
    </svg>
    <div className={css.legend}>{labels.map((label, i) => <button key={i} type="button"
      disabled={pie} aria-pressed={!hidden.includes(i)} onClick={() => {
        setHidden(hidden.includes(i) ? hidden.filter(index => index !== i) : [...hidden, i])
      }}>
      <span style={{ backgroundColor: color(i) }} />{label}{pie && ' · ' + String(slices[i])}
    </button>)}</div>
  </div>
}

/** Composer context-occupancy meter: a ring and percentage below the card fed by the
 * `contextPressure` projection, with a click-open panel of the heuristic
 * `contextBreakdown` composition (system prompt, tools, conversation).
 * Renders nothing until a provider reports both pressure and a route
 * capacity. */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { UseProjection } from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the `contextPressure` / `contextBreakdown` projection key merges.
import type { ContextBreakdownProjection } from '@deepseek-ai/dsh-token-meter/client'
import { Tooltip, useDismissOnOutsidePointer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { CompactPreferences, ComposerBarProps, ManualCompactOutcome } from '../contract/slots.ts'
import { contextOccupancy } from '../context-occupancy.ts'
import { DeepshitContextDockIcon, DeepshitContextTankStage } from './DeepshitContextTank.tsx'
import css from './ContextMeter.module.css'

/**
 * Marker the localized occupancy sentence is split on, so the panel headline
 * keeps the reading in its own tone while each locale still owns the word
 * order (`45% of context used` / `上下文已用 45%`).
 */
const READING_SLOT = '\u0000'

function composition(b: ContextBreakdownProjection) {
  const { tools, reminders } = b
  const mcp = tools?.mcpTokens ?? 0
  const skills = reminders?.skillTokens ?? 0
  const runtime = reminders?.runtimeTokens ?? 0
  return [
    { label: 'context.system', color: css.colorSystem, tokens: b.systemTokens, names: undefined },
    { label: tools ? 'context.native' : 'context.tools', color: css.colorTools, tokens: b.toolsTokens - mcp, names: tools?.native },
    { label: 'context.mcp', color: css.colorMcp, tokens: mcp, names: tools?.mcp },
    { label: 'context.skills', color: css.colorSkills, tokens: skills, names: reminders?.skills },
    { label: 'context.environment', color: css.colorEnvironment, tokens: runtime, names: undefined },
    { label: 'context.messages', color: css.colorMessages, tokens: Math.max(0, b.messageTokens - skills - runtime), names: undefined },
  ] as const
}

const counters = [
  ['context.input', 'uncachedInputTokens'], ['context.read', 'cacheReadTokens'],
  ['context.write', 'cacheWriteTokens'], ['context.output', 'outputTokens'],
] as const

/**
 * Format a token count for the compact context panel.
 * @param value - token count.
 * @param t - Conversation locale seat with shared compact-number templates.
 * @returns Compact localized count using K or M when needed.
 */
function formatTokens(value: number, t: ComposerBarProps['t']): string {
  const scaled = (candidate: number): string => candidate >= 100
    ? String(Math.round(candidate))
    : String(Math.round(candidate * 10) / 10)
  if (value < 1_000) return String(value)
  if (value < 1_000_000) return t('number.thousand', { value: scaled(value / 1_000) })
  return t('number.million', { value: scaled(value / 1_000_000) })
}

type CompactSnapshot = ConfigFormSnapshot<CompactPreferences>

export interface ContextMeterProps {
  preferences?: CompactSnapshot | undefined
  setCompactThreshold?: ComposerBarProps['setCompactThreshold']
  compactNow?: ComposerBarProps['compactNow']
  busy?: boolean
  useProjection: UseProjection
  /** The owning bar's locale seat, passed down as a plain prop. */
  t: ComposerBarProps['t']
  /** The owning bar's application-document portal, which holds the breakdown panel. */
  Portal: ReturnType<ComposerBarProps['useDocumentPortal']>
}

type ThresholdProps = Pick<ContextMeterProps, 't' | 'setCompactThreshold'> & { preferences: CompactSnapshot }

/** The dropdown writes the same revision-fenced preference as the Models page. */
function CompactThreshold({ preferences, setCompactThreshold, t }: ThresholdProps) {
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [custom, setCustom] = useState<{ text: string; revision: number }>()
  const { value, revision, writable } = preferences
  if (!value || revision === undefined || preferences.status !== 'ready') return null
  const locked = !writable || !setCompactThreshold || saving
  const options = [...new Set([50, 60, 70, 80, 90, value.thresholdPercent])].sort((a, b) => a - b)
  const save = async (percent: number | null, expected: number) => {
    if (!setCompactThreshold || locked) return
    setSaving(true)
    setFailed(false)
    try {
      setFailed(!await setCompactThreshold(percent, expected))
    } catch {
      setFailed(true)
    } finally {
      setCustom(undefined)
      setSaving(false)
    }
  }
  const selected = value.enabled ? String(value.thresholdPercent) : 'off'
  const percent = Number(custom?.text)
  const valid = Number.isInteger(percent) && percent >= 20 && percent <= 100
  return (
    <div className={css.auto}>
      <label className={css.row}>
        <span>{t('context.auto')}</span>
        <select className={css.threshold} disabled={locked} aria-label={t('context.auto')}
          value={custom ? 'custom' : selected}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (next === 'custom') {
              setFailed(false)
              setCustom({ text: String(value.thresholdPercent), revision })
            } else {
              void save(next === 'off' ? null : Number(next), revision)
            }
          }}>
          <option value="off">{t('context.off')}</option>
          {options.map(option => <option key={option} value={option}>{option}%</option>)}
          <option value="custom">{t('context.custom')}</option>
        </select>
      </label>
      {custom && <form className={css.custom} onSubmit={(event) => {
        event.preventDefault()
        if (valid) void save(percent, custom.revision)
      }}>
        <input type="number" aria-label={t('context.custom')} min={20} max={100} step={1}
          value={custom.text} disabled={locked} aria-invalid={!valid}
          onChange={(event) => { setCustom({ ...custom, text: event.currentTarget.value }) }} />
        <span> % (20–100)</span>
        <button type="submit" disabled={!valid || locked}>{t('context.apply')}</button>
      </form>}
      {failed ? <div role="alert">{t('context.saveFailed')}</div> : <div className={css.hint}>{t('context.scope')}</div>}
    </div>
  )
}

/**
 * Show model occupancy and manual and automatic compaction controls.
 * @param props - session projections, scoped actions and the composer portal.
 * @returns the meter when capacity and usage are available.
 */
export function ContextMeter({ useProjection, t, Portal, preferences, setCompactThreshold, compactNow, busy }: ContextMeterProps) {
  const pressure = useProjection('contextPressure')
  const [requestPending, setPending] = useState(false)
  const compacting = requestPending || pressure?.compacting === true
  const [result, setResult] = useState<ManualCompactOutcome>()
  const compact = async () => {
    if (!compactNow || busy || compacting) return
    setPending(true)
    setResult(undefined)
    try {
      setResult(await compactNow())
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      setPending(false)
    }
  }
  const breakdown = useProjection('contextBreakdown')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const context = contextOccupancy(pressure)
  const available = context !== null
  const anchorName = `--dsh-context-${useId().replace(/[^\w-]/g, '')}`
  useDismissOnOutsidePointer(rootRef, open && available, setOpen, panelRef)

  // A model switch can temporarily remove capacity while this component stays
  // mounted. Close the now-unavailable panel instead of preserving stale UI.
  useEffect(() => {
    if (!available && open) setOpen(false)
  }, [available, open])

  const closeOnEscape = useCallback((e: KeyboardEvent): void => {
    if (e.key === 'Escape') setOpen(false)
  }, [])

  if (context === null) return null
  const percent = context.percent
  const reading = `${percent}%`
  const ariaLabel = t('context.aria', { percent: reading })
  const [headBefore = '', headAfter = ''] = t('context.aria', { percent: READING_SLOT })
    .split(READING_SLOT)
    .map(part => part.trim())

  // The bar's overall length stays the provider-exact percent; the heuristic
  // breakdown only proportions its colored parts. A zero-width part is dropped
  // instead of rendered: `.segment`'s min-width keeps a hairline part visible,
  // which at 0% occupancy would draw a filled bar over an empty context.
  const breakdownTotal = breakdown === undefined
    ? 0
    : breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens
  const rows = breakdown && composition(breakdown)
  const usage = breakdown?.latestUsage
  const parts = !rows || breakdownTotal === 0
    ? [{ key: 'total', color: undefined, width: percent }]
    : rows.map(row => ({ key: row.label, color: row.color, width: percent * row.tokens / breakdownTotal }))
  const segments = parts.filter(part => part.width > 0)

  return (
    <span ref={rootRef} style={{ anchorName }} className={css.root}>
      <Tooltip label={t('context.aria', { percent: reading })} side="top" delayMs={200} disabled={open} portal>
        <button
          type="button"
          className={css.trigger}
          data-danger={percent >= 90 ? 'true' : undefined}
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => { setResult(undefined); setOpen(!open) }}
        >
          <DeepshitContextDockIcon percent={percent} />
          <span>{reading}</span>
        </button>
      </Tooltip>
      {/* Escape anywhere closes the panel. */}
      {open && <Portal onKeyDown={closeOnEscape}>
        <div
          ref={panelRef}
          className={css.panel}
          style={{ positionAnchor: anchorName }}
          role="dialog"
          aria-label={t('context.used')}
        >
          <div className={css.header}>
            {/* Empty sides collapse through `.headline:empty` so the locale that
                needs no leading (or trailing) text spends no header gap. */}
            <span className={css.headline}>{headBefore}</span>
            <span className={css.percent}>{reading}</span>
            <span className={css.headline}>{headAfter}</span>
            {/* `~`: usedTokens prefers projectedTokens, whose surface delta is
                heuristically repriced on top of the provider-anchored sample. */}
            <span className={css.figures}>
              {`~${formatTokens(context.usedTokens, t)} / ${formatTokens(context.contextWindow, t)}`}
            </span>
          </div>
          <DeepshitContextTankStage
            percent={percent}
            t={t}
            bar={(
              <div className={css.bar}>
                {segments.map(segment => (
                  <div
                    key={segment.key}
                    className={segment.color === undefined ? css.segment : `${css.segment} ${segment.color}`}
                    style={{ width: `${segment.width}%` }}
                  />
                ))}
              </div>
            )}
          />
          {preferences && <CompactThreshold t={t} preferences={preferences} setCompactThreshold={setCompactThreshold} />}
          {rows && <section className={css.sample}>
            <strong>{t('context.estimate')}</strong>
            <dl className={css.rows}>
              {rows.map((row) => {
                if (!row.tokens && !['context.system', 'context.messages', 'context.tools'].includes(row.label)) return null
                const title = <><span className={`${css.swatch} ${row.color}`} aria-hidden />{t(row.label)}</>
                return <div key={row.label} className={css.row}>
                  <dt>{row.names?.length ? <details className={css.inventory}>
                    <summary>{title} <span>{row.names.length}</span></summary>
                    <ul>{row.names.map(name => <li key={name}>{name}</li>)}</ul>
                  </details> : title}</dt>
                  <dd>{`~${formatTokens(row.tokens, t)}`}</dd>
                </div>
              })}
            </dl>
          </section>}
          {usage && <section className={css.sample}>
            <strong>{t('context.latest')}</strong>
            <dl>{counters.map(([label, key]) => <div className={css.row} key={key}>
              <dt>{t(label)}</dt><dd>{usage[key].toLocaleString()}</dd>
            </div>)}</dl>
          </section>}
          {compactNow && <div className={css.manual}>
            <button type="button" disabled={busy || compacting} aria-busy={compacting}
              onClick={() => { void compact() }}>
              {t(compacting ? 'context.compacting' : 'context.compact')}
            </button>
            {!compacting && busy && <div className={css.hint}>{t('context.wait')}</div>}
            {!compacting && result === 'compacted' && <div role="status">{t('context.done')}</div>}
            {!compacting && result === 'empty' && <div role="status">{t('context.empty')}</div>}
            {!compacting && result === 'unavailable' && <div role="alert">{t('context.unavailable')}</div>}
            {!compacting && typeof result === 'object' && <div role="alert">{result.error}</div>}
          </div>}
        </div>
      </Portal>}
    </span>
  )
}

/** Model-based input prediction preferences and usage. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PredictionConfig, PredictionEdit, PredictionSnapshot } from '@deepseek-ai/dsh-api-remotes/client'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TierCandidate } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import css from './ModelsSection.module.css'

const statusKeys = {
  generated: 'predictGenerated', skipped: 'predictSkipped', timeout: 'predictTimeout', cancelled: 'predictCancelled',
  error: 'predictError', filtered: 'predictFiltered', cooldown: 'predictCooldown', noSuggestion: 'predictEmpty',
  private: 'predictPrivate', recent: 'predictRecent',
  unsupportedEffort: 'predictUnsupported',
  budget: 'predictBudget', completeAtLimit: 'predictLimitUsed', emptyResponse: 'predictNoText',
} as const

/**
 * @param props - Live provider catalog and per-user operations.
 * @returns An independent settings card with explicit configuration writes.
 */
export function PredictionSettings({ candidates, operations, t }: {
  candidates: readonly TierCandidate[]
  operations: ModelsOperations
  t: (key: ModelsKey) => string
}) {
  const [current, setCurrent] = useState<PredictionSnapshot>()
  const [draft, setDraft] = useState<PredictionConfig>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const { preferences } = operations
  useEffect(() => {
    let live = true
    void preferences?.().then((result) => {
      if (live) { setCurrent(result); setFailed(!result) }
    })
    return () => { live = false }
  }, [preferences])
  const config = draft ?? current?.config
  const patch = useCallback((change: Partial<PredictionConfig>) => {
    if (!current) return
    setDraft(previous => ({ ...(previous ?? current.config), ...change }))
    setFailed(false)
    setSaved(false)
  }, [current])
  const toggles = useMemo(() => ({
    enabled: (enabled: boolean) => { patch({ enabled }) },
    learning: (learning: boolean) => { patch({ learning }) },
  }), [patch])
  if (!preferences) return null
  if (!config || !current) return failed ? <p role="alert" className={css['notice']}>{t('predictFailed')}</p> : null
  async function update(op: PredictionEdit) {
    if (busy) return
    setBusy(true)
    setSaved(false)
    try {
      const result = await preferences?.(op)
      setFailed(!result)
      if (!result) return
      setCurrent(result)
      if (op.action === 'save') setDraft(undefined)
      setSaved(true)
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (key: 'enabled' | 'learning', label: string) => (
    <div className={css['tierToggle']}>
      <span className={key === 'enabled' ? css['editorTitle'] : css['fieldLabel']}>{label}</span>
      <Switch label={label} checked={config[key]} disabled={busy} onChange={toggles[key]} />
    </div>
  )
  const selected = candidates.findIndex(item => item.provider === config.route?.provider && item.model === config.route.model)
  const model = candidates[selected]
  const effort = config.route?.reasoningEffort
  const following = !config.route
  const followEffort = config.followEffort ?? 'auto'
  const levels = new Map(candidates.flatMap(candidate => candidate.efforts.map(level => [level.id, level.name] as const)))
  const input = config.inputLimit ?? 2000
  const output = config.outputLimit ?? 300
  const invalidBudget = !Number.isInteger(input) || input < 1000 || input > 128000
    || !Number.isInteger(output) || output < 64 || output > 8192
  const invalid = config.enabled && !following && (!model
    || (model.efforts.length > 0 ? !model.efforts.some(item => item.id === effort) : Boolean(effort)))
  const selectInput = [css['input'], css['selectInput']].join(' ')
  const { counts, last } = current
  return (
    <section className={css['rowCard']} aria-label={t('predictTitle')}>
      {toggle('enabled', t('predictTitle'))}
      <p className={css['advancedHint']}>{t('predictHelp')}</p>
      {config.enabled && <>
        <div className={css['predictRow']}>
          <select className={selectInput} aria-label={t('predictModel')} disabled={busy} value={config.route && !model ? -2 : selected}
            onChange={(event) => {
              const next = candidates[Number(event.target.value)]
              patch({ route: next && {
                provider: next.provider, model: next.model, reasoningEffort: next.defaultEffort ?? next.efforts[0]?.id,
              }, followEffort: next ? undefined : 'auto' })
            }}>
            <option value={-1}>{t('predictFollow')}</option>
            {config.route && !model && <option value={-2} disabled>{config.route.model} · {t('tierMissing')}</option>}
            {candidates.map((candidate, index) => <option key={candidate.label} value={index}>{candidate.label}</option>)}
          </select>
          {following && <select className={selectInput} aria-label={t('modelReasoning')} disabled={busy} value={followEffort}
            onChange={(event) => { patch({ followEffort: event.target.value }) }}>
            <option value="auto">{t('predictAuto')}</option>
            <option value="current">{t('predictCurrent')}</option>
            {!['auto', 'current'].includes(followEffort) && !levels.has(followEffort)
              && <option value={followEffort} disabled>{followEffort} · {t('tierMissing')}</option>}
            {Array.from(levels, ([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>}
          {model && model.efforts.length > 0 &&
            <select className={selectInput} aria-label={t('modelReasoning')} disabled={busy} value={effort ?? ''}
              onChange={(event) => { if (config.route) patch({ route: { ...config.route, reasoningEffort: event.target.value } }) }}>
              {invalid && <option value={effort ?? ''} disabled>{t('tierMissing')}</option>}
              {model.efforts.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>}
        </div>
        <div className={css['predictRow']}>
          {(['inputLimit', 'outputLimit'] as const).map((key) => {
            const incoming = key === 'inputLimit'
            const options = incoming ? [1000, 2000, 4000, 8000, 12000, 20000, 32000, 64000] : [100, 300, 500, 1000, 2000, 4000]
            return <label key={key} className={css['budgetField']}>
              {t(incoming ? 'predictInput' : 'predictOutput')}
              <input type="number" list={key} min={incoming ? 1000 : 64} max={incoming ? 128000 : 8192}
                className={css['input']} disabled={busy} value={(incoming ? input : output) || ''}
                onChange={(event) => { patch({ [key]: Number(event.target.value) }) }} />
              <datalist id={key}>{options.map(value => <option value={value} key={value} />)}</datalist>
            </label>
          })}
        </div>
        <p className={css['advancedHint']}>{following && (candidates.length ? t('predictCharge') : t('predictWait'))} {t('predictCost')}</p>
        {model && model.efforts.length > 0 && <p className={css['advancedHint']}>{t('predictEffortHint')}</p>}
        {toggle('learning', t('predictLearn'))}
        <p className={css['advancedHint']}>{t('predictPrivacy')}</p>
      </>}
      {draft && <div className={css['editorActions']}>
        <button className={css['secondaryButton']} type="button" disabled={busy} onClick={() => { setDraft(undefined); setFailed(false) }}>{t('cancel')}</button>
        <button className={css['primaryButton']} type="button" disabled={busy || invalid || invalidBudget}
          onClick={() => { void update({ action: 'save', config }) }}>{t('apply')}</button>
      </div>}
      {(failed || invalidBudget || (invalid && config.route)) && <p className={css['notice']} role="alert">{t('predictFailed')}</p>}
      {saved && <p className={css['savedNotice']} role="status">{t('predictSaved')}</p>}
      {(!draft || config.enabled) && (
        <details className={css['predictDetails']}>
          <summary>{t('predictUsage')}</summary>
          <p className={css['advancedHint']}>{t('predictStats').replace(/\{(\w+)\}/gu, (_, key: string) => String(counts[key] ?? 0))}</p>
          {Object.keys(counts).filter(name => name.startsWith('generated:')).map((name) => {
            const pair = name.slice(10)
            const accepted = counts['accepted:' + pair] ?? 0
            const total = counts[name] ?? 1
            return <div className={css['advancedHint']} key={name}>{pair} · {t('predictRate')} {accepted}/{total}
              {' · '}{Math.round(accepted * 100 / total)}%</div>
          })}
          {last && <div className={css['predictLast']}>
            <strong>{t(last.source === 'review' ? 'predictReview' : 'predictReply')} · {t(statusKeys[last.status])}</strong>
            <div>{t(last.following ? 'predictFollow' : 'predictPinned')}</div>
            <div>{[last.route.provider, last.route.model, last.route.reasoningEffort].filter(Boolean).join(' · ')}</div>
            <div>{t('predictTokens').replace('{input}', last.inputLimit ? String(last.input) + ' / ' + String(last.inputLimit) : String(last.input)).replace('{output}', String(last.output))
              .replace('{limit}', String(last.maxTokens))}
            {' · '}{new Intl.NumberFormat(undefined, { style: 'unit', unit: 'millisecond' }).format(last.duration)}
            </div>
            {last.turns && <div>{t('predictTurns')} {last.turns}</div>}
            {last.status === 'budget' && <div>{t('predictEffortHint')}</div>}
          </div>}
          {config.learning && <label className={css['tierToggle']}><span className={css['fieldLabel']}>{t('predictRetention')}</span>
            <select className={selectInput} disabled={busy} value={config.days}
              onChange={(event) => { patch({ days: Number(event.target.value) }) }}>
              {[30, 90, 180, 365].map(days => <option key={days}>{days}</option>)}
            </select>
          </label>}
          <div className={css['editorActions']}>
            {confirm && <button type="button" className={css['textAction']} onClick={() => { setConfirm(false) }}>{t('cancel')}</button>}
            <button type="button" disabled={busy} className={css['secondaryButton']}
              onClick={() => { if (confirm) void update({ action: 'clear' }); else setConfirm(true) }}>{t(confirm ? 'predictConfirm' : 'predictClear')}</button>
          </div>
        </details>
      )}
    </section>
  )
}

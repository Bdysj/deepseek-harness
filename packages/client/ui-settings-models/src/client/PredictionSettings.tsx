/** Local input prediction settings and phrase management. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PredictionConfig, PredictionEdit, PredictionSnapshot } from '@deepseek-ai/dsh-api-remotes/client'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TierCandidate } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import css from './ModelsSection.module.css'

const intents = ['start', 'continue', 'test', 'explain', 'review'] as const
const intentKeys = ['predictStart', 'predictContinue', 'predictTest', 'predictExplain', 'predictReview'] as const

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
  const [text, setText] = useState('')
  const [previous, setPrevious] = useState('')
  const [intent, setIntent] = useState<string>('start')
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
    global: (global: boolean) => { patch({ global }) },
    workspace: (workspace: boolean) => { patch({ workspace }) },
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
      setPrevious('')
      setText('')
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (key: 'enabled' | 'global' | 'workspace', label: string) => (
    <div className={css['tierToggle']}>
      <span className={key === 'enabled' ? css['editorTitle'] : css['fieldLabel']}>{label}</span>
      <Switch label={label} checked={config[key]} disabled={busy} onChange={toggles[key]} />
    </div>
  )
  const selected = candidates.findIndex(item => item.provider === config.route?.provider && item.model === config.route.model)
  const model = candidates[selected]
  const effort = config.route?.reasoningEffort
  const invalid = config.enabled && config.mode !== 'local' && config.route && (!model
    || (model.efforts.length > 0 ? !model.efforts.some(item => item.id === effort) : Boolean(effort)))
  const selectInput = [css['input'], css['selectInput']].join(' ')
  const counts = current.counts
  return (
    <section className={css['rowCard']} aria-label={t('predictTitle')}>
      {toggle('enabled', t('predictTitle'))}
      <p className={css['advancedHint']}>{t('predictHelp')}</p>
      {config.enabled && <>
        <div className={css['predictRow']}>
          <select className={selectInput} aria-label={t('predictTitle')} disabled={busy} value={config.mode}
            onChange={(event) => { patch({ mode: event.target.value === 'local' ? 'local' : event.target.value === 'model' ? 'model' : 'hybrid' }) }}>
            <option value="local">{t('predictLocal')}</option>
            <option value="hybrid">{t('predictHybrid')}</option>
            <option value="model">{t('predictModel')}</option>
          </select>
          {config.mode !== 'local' && <>
            <select className={selectInput} aria-label={t('model')} disabled={busy} value={config.route && !model ? -2 : selected}
              onChange={(event) => {
                const next = candidates[Number(event.target.value)]
                patch({ route: next && {
                  provider: next.provider, model: next.model, reasoningEffort: next.defaultEffort ?? next.efforts[0]?.id,
                } })
              }}>
              <option value={-1}>{t('predictNoModel')}</option>
              {config.route && !model && <option value={-2} disabled>{config.route.model} · {t('tierMissing')}</option>}
              {candidates.map((candidate, index) => <option key={candidate.label} value={index}>{candidate.label}</option>)}
            </select>
            {model && model.efforts.length > 0 &&
              <select className={selectInput} aria-label={t('modelReasoning')} disabled={busy} value={effort ?? ''}
                onChange={(event) => { if (config.route) patch({ route: { ...config.route, reasoningEffort: event.target.value } }) }}>
                {invalid && <option value={effort ?? ''} disabled>{t('tierMissing')}</option>}
                {model.efforts.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>}
          </>}
        </div>
        {config.mode !== 'local' && <p className={css['advancedHint']}>{t('predictCost')}</p>}
        {toggle('global', t('predictGlobal'))}
        {toggle('workspace', t('predictWorkspace'))}
        <p className={css['advancedHint']}>{t('predictPrivacy')}</p>
        <label className={css['tierToggle']}><span className={css['fieldLabel']}>{t('predictRetention')}</span>
          <select className={selectInput} disabled={busy} value={config.days}
            onChange={(event) => { patch({ days: Number(event.target.value) }) }}>
            {[30, 90, 180, 365].map(days => <option key={days}>{days}</option>)}
          </select>
        </label>
      </>}
      {draft && <div className={css['editorActions']}>
        <button className={css['secondaryButton']} type="button" disabled={busy} onClick={() => { setDraft(undefined); setFailed(false) }}>{t('cancel')}</button>
        <button className={css['primaryButton']} type="button" disabled={busy || Boolean(invalid)}
          onClick={() => { void update({ action: 'save', config }) }}>{t('apply')}</button>
      </div>}
      {(failed || invalid) && <p className={css['notice']} role="alert">{t('predictFailed')}</p>}
      {saved && <p className={css['savedNotice']} role="status">{t('predictSaved')}</p>}
      {(config.enabled || current.phrases.length > 0 || Object.keys(counts).length > 0) && (
        <details className={css['predictDetails']}>
          <summary>{t('predictPhrases')} ({current.phrases.length})</summary>
          <p className={css['advancedHint']}>{t('predictStats').replace(/\{(\w+)\}/gu, (_, key: string) => String(counts[key] ?? 0))}</p>
          <div className={css['predictRow']}>
            <select className={selectInput} aria-label={t('predictPhrases')} value={intent} onChange={(e) => { setIntent(e.target.value) }}>
              {intentKeys.map((key, i) => <option key={key} value={intents[i]}>{t(key)}</option>)}
            </select>
            <input className={css['input']} aria-label={t('predictPin')} maxLength={80} value={text} onChange={(e) => { setText(e.target.value) }} />
            <button type="button" disabled={busy || !text.trim()} className={css['secondaryButton']}
              onClick={() => { void update({ action: 'pin', intent, text, ...previous ? { previous } : {} }) }}>{t('predictPin')}</button>
          </div>
          {current.phrases.map(row => (
            <div className={css['predictRow']} key={JSON.stringify(row)}>
              <span>{row.manual ? t('predictPin') : t('predictLearned')} · {t(intentKeys[intents.findIndex(name => name === row.intent)] ?? 'predictPhrases')} · {row.text}</span>
              <button type="button" className={css['textAction']} disabled={busy}
                onClick={() => { setText(row.text); setPrevious(row.text); setIntent(row.intent) }}>{t('edit')}</button>
              <button type="button" className={css['textAction']} disabled={busy}
                onClick={() => { void update({ action: 'delete', text: row.text }) }}>{t('remove')}</button>
            </div>
          ))}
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

// The Models page stages the entire ordered team policy in one revision-fenced write.
import { useCallback, useMemo, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsSettingsState, TierCandidate } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

type Tier = { level: number; provider: string; model: string; reasoningEffort?: string }
type Policy = {
  maxDepth: number
  maxActiveSubagents: number
  tierRouting: boolean
  tierUpgrade: boolean
  tierDowngrade: boolean
  modelTiers: Tier[]
}

interface Props {
  state: ModelsSettingsState
  operations: ModelsOperations
  t: (key: ModelsKey) => string
  refresh: () => Promise<void>
}

function key(route: Pick<Tier, 'provider' | 'model'>): string {
  return JSON.stringify([route.provider, route.model])
}

function row(level: number, choice: TierCandidate, effort = choice.defaultEffort): Tier {
  const reasoningEffort = effort ?? choice.efforts[0]?.id
  return { level, provider: choice.provider, model: choice.model, ...reasoningEffort ? { reasoningEffort } : {} }
}

/**
 * Edit global team assignments using the same provider catalog as the conversation picker.
 * @param props - model page snapshot, localized strings and revision-aware operations.
 * @returns the settings card while the subagent namespace is served.
 */
export function TeamRouting({ state, operations, t, refresh }: Props) {
  const [draft, setDraft] = useState<{ policy: Policy; revision: number }>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const namespace = state.namespaces.get('subagent')
  const policy = useMemo(() => {
    const current = namespace?.value as Partial<Policy> | undefined
    return draft?.policy ?? {
      maxDepth: current?.maxDepth ?? 1,
      maxActiveSubagents: current?.maxActiveSubagents ?? 8,
      tierRouting: current?.tierRouting ?? false,
      tierUpgrade: current?.tierUpgrade ?? true,
      tierDowngrade: current?.tierDowngrade ?? false,
      modelTiers: current?.modelTiers ?? [],
    }
  }, [draft, namespace])
  const choices = new Map(state.tierCandidates?.map(candidate => [key(candidate), candidate]))
  const locked = saving || !state.writable || state.status !== 'ready'
  const invalid = !Number.isSafeInteger(policy.maxDepth) || policy.maxDepth < 0
    || !Number.isSafeInteger(policy.maxActiveSubagents) || policy.maxActiveSubagents < 1
    || policy.tierRouting && (!policy.modelTiers.length || policy.modelTiers.some((tier) => {
      const candidate = choices.get(key(tier))
      if (!candidate) return true
      if (!candidate.efforts.length) return tier.reasoningEffort !== undefined
      return !candidate.efforts.some(e => e.id === tier.reasoningEffort)
    }))
  const change = useCallback((patch: Partial<Policy>) => {
    if (!namespace) return
    setSaved(false)
    setError('')
    setDraft({ policy: { ...policy, ...patch }, revision: draft?.revision ?? namespace.revision })
  }, [policy, namespace, draft])
  const toggles = useMemo(() => ({
    tierRouting: (tierRouting: boolean) => { change({ tierRouting }) },
    tierUpgrade: (tierUpgrade: boolean) => { change({ tierUpgrade }) },
    tierDowngrade: (tierDowngrade: boolean) => { change({ tierDowngrade }) },
  }), [change])
  if (!namespace) return null
  const replace = (level: number, tier?: Tier) => {
    const modelTiers = policy.modelTiers.filter(item => item.level !== level)
    if (tier) modelTiers.push(tier)
    change({ modelTiers: modelTiers.sort((a, b) => a.level - b.level) })
  }
  const save = async () => {
    if (!draft || locked || invalid) return
    setSaving(true)
    setError('')
    try {
      const result = await operations.writeSettings(namespace.ns, Object.entries(policy).map(([field, value]) => ({
        op: 'set', path: [field], value,
      })), draft.revision)
      if (result.kind !== 'written') {
        setError(result.message)
        return
      }
      await refresh()
      setDraft(undefined)
      setSaved(true)
    } finally {
      setSaving(false)
    }
  }
  const toggle = (field: 'tierRouting' | 'tierUpgrade' | 'tierDowngrade', label: string) => (
    <div className={styles['tierToggle']}>
      <span className={styles[field === 'tierRouting' ? 'editorTitle' : 'fieldLabel']}>{label}</span>
      <Switch label={label} checked={policy[field]} disabled={locked} onChange={toggles[field]} />
    </div>
  )
  const selectInput = [styles['input'], styles['selectInput']].join(' ')
  return (
    <section className={styles['rowCard']} aria-label={t('teamRouting')}>
      {toggle('tierRouting', t('teamRouting'))}
      <p className={styles['advancedHint']}>{t('tierHint')}</p>
      {(['maxDepth', 'maxActiveSubagents'] as const).map(field => (
        <label key={field} className={styles['tierToggle']}>
          <span className={styles['fieldLabel']}>{t(field)}</span>
          <input type="number" className={styles['input']} style={{ maxWidth: 112 }} disabled={locked}
            min={field === 'maxDepth' ? 0 : 1} step={1}
            value={Number.isNaN(policy[field]) ? '' : policy[field]}
            onChange={(event) => { change({ [field]: event.currentTarget.valueAsNumber }) }} />
        </label>
      ))}
      {policy.tierRouting && <>
        {[1, 2, 3, 4, 5].map((level) => {
          const tier = policy.modelTiers.find(item => item.level === level)
          const id = tier ? key(tier) : ''
          const choice = choices.get(id)
          const efforts = choice?.efforts ?? []
          const label = t('tierLabel').replace('{level}', String(level))
          const missing = tier?.reasoningEffort && !efforts.some(e => e.id === tier.reasoningEffort)
          return (
            <div key={level} className={styles['tierRow']}>
              <span className={styles['fieldLabel']}>{label}</span>
              <select className={selectInput} aria-label={label + ' ' + t('model')} disabled={locked}
                value={id} onChange={(event) => {
                  const next = choices.get(event.target.value)
                  replace(level, next && row(level, next))
                }}>
                <option value="">{t('tierEmpty')}</option>
                {tier && !choice && <option disabled value={id}>{tier.model} · {tier.provider} · {t('tierMissing')}</option>}
                {Array.from(choices, ([value, candidate]) =>
                  <option key={value} value={value} title={candidate.model}>{candidate.label}</option>)}
              </select>
              {choice && (efforts.length > 0 || missing) && (
                <select className={selectInput} aria-label={label + ' ' + t('modelReasoning')}
                  value={tier?.reasoningEffort ?? ''} disabled={locked}
                  onChange={(event) => { replace(level, row(level, choice, event.target.value)) }}>
                  {(missing || !tier?.reasoningEffort) && <option disabled value={tier?.reasoningEffort ?? ''}>{t('tierMissing')}</option>}
                  {efforts.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              )}
            </div>
          )
        })}
        {toggle('tierUpgrade', t('tierUp'))}
        {toggle('tierDowngrade', t('tierDown'))}
        {state.tierError && <div className={styles['notice']} role="alert">{state.tierError}
          <button type="button" className={styles['textAction']} onClick={() => { void refresh() }}>{t('retry')}</button>
        </div>}
      </>}
      {(error || invalid) && <p className={styles['notice']} role="alert">{error || t('tierInvalid')}</p>}
      {saved && <p className={styles['savedNotice']} role="status">{t('tierSaved')}</p>}
      {draft && <div className={styles['editorActions']}>
        <button className={styles['secondaryButton']} disabled={saving} type="button"
          onClick={() => { setDraft(undefined); setError('') }}>{t('cancel')}</button>
        <button className={styles['primaryButton']} disabled={locked || invalid} type="button"
          onClick={() => { void save() }}>{t('apply')}</button>
      </div>}
    </section>
  )
}

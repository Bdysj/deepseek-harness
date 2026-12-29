// Profile preferences for automatic context compaction.
import { useCallback, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsSettingsState } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

interface Props {
  state: ModelsSettingsState
  operations: ModelsOperations
  t: (key: ModelsKey) => string
  refresh: () => Promise<void>
}

type Draft = { enabled: boolean; percent: string; revision: number }

/**
 * Edit automatic triggers independently of the manual compact command.
 * @param props - current settings and revision-aware write operations.
 * @returns the settings card when the host provides compaction preferences.
 */
export function CompactionSettings({ state, operations, t, refresh }: Props) {
  const namespace = state.namespaces.get('compaction-settings')
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const current = namespace?.value as { enabled?: boolean; thresholdPercent?: number } | undefined
  const enabled = draft?.enabled ?? current?.enabled ?? true
  const percent = draft?.percent ?? String(current?.thresholdPercent ?? 80)
  const revision = draft?.revision ?? namespace?.revision
  const change = useCallback((nextEnabled: boolean, nextPercent: string) => {
    if (revision === undefined) return
    setSaved(false)
    setError('')
    setDraft({ enabled: nextEnabled, percent: nextPercent, revision })
  }, [revision])
  const threshold = Number(percent)
  const invalid = !Number.isInteger(threshold) || threshold < 20 || threshold > 100
  const toggle = useCallback((checked: boolean) => {
    change(checked, invalid ? String(current?.thresholdPercent ?? 80) : percent)
  }, [change, current?.thresholdPercent, invalid, percent])
  if (!namespace) return null
  const locked = saving || !state.writable || state.status !== 'ready'
  const save = async () => {
    if (!draft || invalid || locked) return
    setSaving(true)
    setError('')
    try {
      const result = await operations.writeSettings(namespace.ns, [
        { op: 'set', path: ['enabled'], value: enabled },
        { op: 'set', path: ['thresholdPercent'], value: threshold },
      ], draft.revision)
      if (result.kind !== 'written') {
        setError(result.message)
        return
      }
      await refresh()
      setDraft(undefined)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className={styles['rowCard']} aria-label={t('autoCompact')}>
      <div className={styles['tierToggle']}>
        <span className={styles['editorTitle']}>{t('autoCompact')}</span>
        <Switch label={t('autoCompact')} checked={enabled} disabled={locked} onChange={toggle} />
      </div>
      <p className={styles['advancedHint']}>{t(enabled ? 'compactHint' : 'compactOff')}</p>
      {enabled && <label className={styles['tierToggle']}>
        <span className={styles['fieldLabel']}>{t('compactThreshold')}</span>
        <span className={styles['fieldLabel']}>
          <input className={styles['input']} type="number" min={20} max={100} step={1}
            aria-label={t('compactThreshold')} aria-invalid={invalid} disabled={locked}
            value={percent} onChange={(event) => { change(enabled, event.currentTarget.value) }} />
          %
        </span>
      </label>}
      {(error || invalid) && <p className={styles['notice']} role="alert">{error || t('compactInvalid')}</p>}
      {saved && <p className={styles['savedNotice']} role="status">{t('compactSaved')}</p>}
      {draft && <div className={styles['editorActions']}>
        <button className={styles['secondaryButton']} disabled={saving} type="button"
          onClick={() => { setDraft(undefined); setError('') }}>{t('cancel')}</button>
        <button className={styles['primaryButton']} disabled={locked || invalid} type="button"
          onClick={() => { void save() }}>{t('apply')}</button>
      </div>}
    </section>
  )
}

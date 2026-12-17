/** General Settings editor for the final token evolution milestone. */
import { useCallback, useId, useState, type ChangeEvent, type FormEvent } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { DEFAULT_TOKEN_GOAL, TOKEN_GOAL_MAX, TOKEN_GOAL_MIN, type ChatSettings } from '../../chat-settings.ts'
import css from './PreferenceRow.module.css'

/** Binding to the accepted Chat settings and its serialized write operation. */
export interface TokenGoalRowInjected {
  hooks: { settings: ObservableSnapshot<ConfigFormSnapshot<ChatSettings>> }
  setGoal: (tokens: number) => Promise<boolean>
}

/** @param props - localized labels and the accepted settings binding. @returns the token goal editor. */
export function TokenGoalRow({ useSettings, setGoal, t }:
  PropsRuntime<'settings.general.item'> & PropsLocale<'chat'> & InjectFace<TokenGoalRowInjected>) {
  const { value, status, writable } = useSettings(snapshot => snapshot)
  const goal = value?.tokenGoal ?? DEFAULT_TOKEN_GOAL
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const disabled = saving || status !== 'ready' || !writable
  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setDraft(event.currentTarget.value)
    setFailed(false)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (disabled || draft === undefined) return
    setFailed(false)
    setSaving(true)
    try {
      if (await setGoal(Number(draft))) setDraft(undefined)
      else setFailed(true)
    } catch (_writeFailed) {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={`${css.row} ${css.tokenGoalRow}`} onSubmit={(event) => { void submit(event) }}>
      <div className={css.rowText}>
        <label className={css.title} htmlFor={id}>{t('settings.tokenGoal.title')}</label>
        <div id={`${id}-hint`} className={css.desc}>{t('settings.tokenGoal.description')}</div>
        {failed && <div role="alert" className={css.desc}>{t('settings.tokenGoal.failed')}</div>}
      </div>
      <div className={css.tokenGoalControls}>
        <Input
          id={id}
          type="number"
          required
          min={TOKEN_GOAL_MIN}
          max={TOKEN_GOAL_MAX}
          step={1}
          value={draft ?? String(goal)}
          aria-describedby={`${id}-hint`}
          disabled={disabled}
          onChange={change}
        />
        <Button variant="outline" type="submit" disabled={disabled || draft === undefined || Number(draft) === goal}>
          {t('settings.tokenGoal.save')}
        </Button>
      </div>
    </form>
  )
}

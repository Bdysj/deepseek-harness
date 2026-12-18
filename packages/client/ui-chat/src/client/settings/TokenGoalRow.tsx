/** General Settings editors for the session and single-turn token intensity thresholds. */
import { useCallback, useId, useState, type ChangeEvent, type SyntheticEvent } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  DEFAULT_TOKEN_GOAL,
  DEFAULT_TURN_TOKEN_GOAL,
  TOKEN_GOAL_MAX,
  TOKENS_PER_MILLION,
  formatTokenGoalMillions,
  parseTokenGoalMillions,
  type ChatSettings,
} from '../../chat-settings.ts'
import css from './PreferenceRow.module.css'

/** Smallest user-entered threshold in the M-unit input (0.001 M = 1,000 tokens). */
const MIN_INPUT_TOKENS = 1_000
const MIN_INPUT_MILLIONS = MIN_INPUT_TOKENS / TOKENS_PER_MILLION
const MAX_INPUT_MILLIONS = Math.floor(TOKEN_GOAL_MAX / TOKENS_PER_MILLION)

/** Binding to the accepted Chat settings and serialized write operations for both token thresholds. */
export interface TokenGoalRowInjected {
  hooks: { settings: ObservableSnapshot<ConfigFormSnapshot<ChatSettings>> }
  setGoal: (tokens: number) => Promise<boolean>
  setTurnGoal: (tokens: number) => Promise<boolean>
}

interface TokenGoalFieldProps {
  readonly title: string
  readonly description: string
  readonly failedText: string
  readonly unit: string
  readonly saveLabel: string
  readonly goal: number
  readonly ready: boolean
  readonly writable: boolean
  readonly onSave: (tokens: number) => Promise<boolean>
}

function TokenGoalField({
  title,
  description,
  failedText,
  unit,
  saveLabel,
  goal,
  ready,
  writable,
  onSave,
}: TokenGoalFieldProps) {
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const disabled = saving || !ready || !writable
  const parsed = draft === undefined ? null : parseTokenGoalMillions(draft, MIN_INPUT_TOKENS, TOKEN_GOAL_MAX)
  const submitDisabled = disabled || parsed === null || parsed === goal

  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setDraft(event.currentTarget.value)
    setFailed(false)
  }, [])

  async function submit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (disabled || parsed === null || parsed === goal) return
    setFailed(false)
    setSaving(true)
    try {
      if (await onSave(parsed)) setDraft(undefined)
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
        <label className={css.title} htmlFor={id}>{title}</label>
        <div id={`${id}-hint`} className={css.desc}>{description}</div>
        {failed && <div role="alert" className={css.desc}>{failedText}</div>}
      </div>
      <div className={css.tokenGoalControls}>
        <span className={css.tokenGoalInputGroup}>
          <Input
            className={css.tokenGoalInput ?? ''}
            id={id}
            type="number"
            inputMode="decimal"
            required
            min={MIN_INPUT_MILLIONS}
            max={MAX_INPUT_MILLIONS}
            step="any"
            value={draft ?? formatTokenGoalMillions(goal)}
            aria-describedby={`${id}-hint`}
            disabled={disabled}
            onChange={change}
          />
          <span className={css.tokenGoalUnit}>{unit}</span>
        </span>
        <Button variant="outline" type="submit" disabled={submitDisabled}>
          {saveLabel}
        </Button>
      </div>
    </form>
  )
}

/**
 * @param props - localized labels and the accepted settings binding.
 * @returns session and single-turn token goal editors in millions (M).
 */
export function TokenGoalRow({ useSettings, setGoal, setTurnGoal, t }:
  PropsRuntime<'settings.general.item'> & PropsLocale<'chat'> & InjectFace<TokenGoalRowInjected>) {
  const { value, status, writable } = useSettings(snapshot => snapshot)
  const ready = status === 'ready'
  const unit = t('settings.tokenGoal.unit')
  const saveLabel = t('settings.tokenGoal.save')

  return (
    <>
      <TokenGoalField
        title={t('settings.tokenGoal.title')}
        description={t('settings.tokenGoal.description')}
        failedText={t('settings.tokenGoal.failed')}
        unit={unit}
        saveLabel={saveLabel}
        goal={value?.tokenGoal ?? DEFAULT_TOKEN_GOAL}
        ready={ready}
        writable={writable}
        onSave={setGoal}
      />
      <TokenGoalField
        title={t('settings.turnTokenGoal.title')}
        description={t('settings.turnTokenGoal.description')}
        failedText={t('settings.turnTokenGoal.failed')}
        unit={unit}
        saveLabel={saveLabel}
        goal={value?.turnTokenGoal ?? DEFAULT_TURN_TOKEN_GOAL}
        ready={ready}
        writable={writable}
        onSave={setTurnGoal}
      />
    </>
  )
}

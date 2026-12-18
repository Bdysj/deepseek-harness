/** Effects Settings page: the Session deletion effect, its sound, a preview, and the token level thresholds. */
import { useCallback, useId, useState } from 'react'
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  DEFAULT_DELETE_EFFECT, DEFAULT_DELETE_EFFECT_SOUND, DELETE_EFFECTS, type DeleteEffect,
} from '../../chat-settings.ts'
import { TokenGoalRow, type TokenGoalRowInjected } from './TokenGoalRow.tsx'
import rowCss from './PreferenceRow.module.css'
import css from './EffectsSection.module.css'

/** Settings binding, token writes, effect writes, and the preview player. */
export interface EffectsSectionInjected extends TokenGoalRowInjected {
  /** Save the deletion effect; resolves false when the write is refused. */
  setDeleteEffect: (effect: DeleteEffect) => Promise<boolean>
  /** Save whether the deletion effect plays sound; resolves false when the write is refused. */
  setDeleteEffectSound: (enabled: boolean) => Promise<boolean>
  /** Play an effect over the window with sample content; deletes nothing. */
  previewDeleteEffect: (effect: DeleteEffect, sound: boolean) => void
}

type Write = 'idle' | 'pending' | 'failed'

/**
 * @param props - section owner props, localized labels, and the injected settings binding and writers.
 * @returns the Effects Settings page.
 */
export function EffectsSection(props:
  PropsRuntime<'settings.section'> & PropsLocale<'chat'> & InjectFace<EffectsSectionInjected>) {
  const { useSettings, setDeleteEffect, setDeleteEffectSound, previewDeleteEffect, t } = props
  const { value, status, writable } = useSettings(snapshot => snapshot)
  const [write, setWrite] = useState<Write>('idle')
  const headingId = useId()
  const effectTitleId = useId()
  const effect = value?.deleteEffect ?? DEFAULT_DELETE_EFFECT
  const sound = value?.deleteEffectSound ?? DEFAULT_DELETE_EFFECT_SOUND
  const disabled = write === 'pending' || status !== 'ready' || !writable

  const save = useCallback((operation: () => Promise<boolean>): void => {
    setWrite('pending')
    void operation()
      .then(accepted => accepted ? 'idle' as const : 'failed' as const, () => 'failed' as const)
      .then(setWrite)
  }, [])
  const changeSound = useCallback((next: boolean): void => { save(() => setDeleteEffectSound(next)) }, [save, setDeleteEffectSound])
  const preview = useCallback((): void => { previewDeleteEffect(effect, sound) }, [previewDeleteEffect, effect, sound])

  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('settings.effects.nav')}</h2>
      <section className={css.group} aria-labelledby={`${headingId}-delete`}>
        <h3 id={`${headingId}-delete`} className={css.groupTitle}>{t('settings.effects.deleteGroup')}</h3>
        <div className={css.card}>
          <div className={css.choiceRow}>
            <div className={rowCss.rowText}>
              <div id={effectTitleId} className={rowCss.title}>{t('settings.effects.effect.title')}</div>
              <div className={rowCss.desc}>{t('settings.effects.effect.description')}</div>
              {write === 'failed' && <div role="alert" className={rowCss.desc}>{t('settings.effects.failed')}</div>}
            </div>
            <div className={css.choices} role="radiogroup" aria-labelledby={effectTitleId}>
              {DELETE_EFFECTS.map(id => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={id === effect}
                  className={css.choice}
                  disabled={disabled}
                  onClick={() => { if (id !== effect) save(() => setDeleteEffect(id)) }}
                >
                  <span className={css.choiceName}>{t(`settings.effects.${id}.name`)}</span>
                  <span className={css.choiceDesc}>{t(`settings.effects.${id}.description`)}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={rowCss.row}>
            <div className={rowCss.rowText}>
              <div className={rowCss.title}>{t('settings.effects.sound.title')}</div>
              <div className={rowCss.desc}>{t('settings.effects.sound.description')}</div>
            </div>
            <Switch
              label={t('settings.effects.sound.title')}
              checked={sound}
              disabled={disabled}
              onChange={changeSound}
            />
          </div>
          <div className={`${rowCss.row} ${css.lastRow}`}>
            <div className={rowCss.rowText}>
              <div className={rowCss.title}>{t('settings.effects.preview.title')}</div>
              <div className={rowCss.desc}>{t('settings.effects.preview.description')}</div>
            </div>
            <Button variant="outline" onClick={preview}>
              {t('settings.effects.preview.action')}
            </Button>
          </div>
        </div>
      </section>
      <section className={css.group} aria-labelledby={`${headingId}-token`}>
        <h3 id={`${headingId}-token`} className={css.groupTitle}>{t('settings.effects.tokenGroup')}</h3>
        <div className={`${css.card} ${css.tokenCard}`}>
          <TokenGoalRow {...props} />
        </div>
      </section>
    </div>
  )
}

/** Optional Electron status presentation; the native shell owns actions and Web owns visible copy. */
import { Button, IconDownloadOutlineRegular, IconLoadingOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './DesktopUpdateIndicator.module.css'
import rowCss from './DesktopChannelRow.module.css'
import type { DesktopUpdateFailureKind, DesktopUpdatePresentation, DesktopUpdateView } from '../types.ts'
import type { SettingsRootInjected } from './shell-contract.ts'

type SettingsTranslate = PropsLocale<'settings'>['t']

const BUSY_PHASES: ReadonlySet<DesktopUpdatePresentation['phase']> = new Set([
  'checking', 'downloading', 'verifying', 'installing',
])

const PROGRESS_RING_RADIUS = 5.5
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS

function DownloadProgressRing({ percent }: { readonly percent: number }) {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)))
  const offset = PROGRESS_RING_CIRCUMFERENCE * (1 - clamped / 100)
  return (
    <svg
      className={css.progressRing}
      width={14}
      height={14}
      viewBox="0 0 14 14"
      data-progress-ring={clamped}
      aria-hidden="true"
    >
      <circle className={css.progressTrack} cx={7} cy={7} r={PROGRESS_RING_RADIUS} fill="none" strokeWidth={1.75} />
      <circle
        className={css.progressArc}
        cx={7}
        cy={7}
        r={PROGRESS_RING_RADIUS}
        fill="none"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeDasharray={PROGRESS_RING_CIRCUMFERENCE}
        strokeDashoffset={offset}
      />
    </svg>
  )
}

function updateCopy(state: DesktopUpdatePresentation, t: SettingsTranslate): { label: string; detail: string } {
  if (state.configurationError !== undefined) return { label: t('desktop.channel.unavailable'), detail: t(`desktop.update.configuration.${state.configurationError}`) }
  const labels: Readonly<Record<DesktopUpdatePresentation['phase'], string>> = {
    idle: '',
    checking: t('desktop.update.checking'),
    available: t('desktop.update.available'),
    downloading: t('desktop.update.progress', { percent: state.percent ?? 0 }),
    verifying: t('desktop.update.verifying'),
    installing: t('desktop.update.installing'),
    ready: t('desktop.update.ready'),
    error: t('desktop.update.retry'),
  }
  const label = labels[state.phase]
  if (state.phase === 'checking' || state.phase === 'verifying' || state.phase === 'installing') {
    return { label, detail: state.version ?? label }
  }
  if (state.phase === 'error') {
    const failures: Readonly<Record<DesktopUpdateFailureKind, string>> = {
      configuration: t('desktop.update.configurationFailed'),
      check: t('desktop.update.checkFailed'),
      'check-network': t('desktop.update.checkNetworkFailed'),
      'check-missing-version': t('desktop.update.checkMissingVersion'),
      'check-invalid-version': t('desktop.update.checkInvalidVersion'),
      download: t('desktop.update.downloadFailed'),
      'download-space': t('desktop.update.downloadSpaceFailed'),
      'download-permission': t('desktop.update.downloadPermissionFailed'),
      'download-busy': t('desktop.update.downloadBusyFailed'),
      'download-network': t('desktop.update.downloadNetworkFailed'),
      install: t('desktop.update.installFailed'),
      'install-network': t('desktop.update.installNetworkFailed'),
      'stop-failed': t('desktop.update.stopFailed'),
      'tasks-changed': t('desktop.update.tasksChanged'),
      'tasks-unavailable': t('desktop.update.tasksUnavailable'),
      'fullscreen-timeout': t('desktop.update.fullscreenTimeout'),
    }
    return { label, detail: failures[state.failure ?? 'install'] }
  }
  if (state.phase === 'downloading' && state.version !== undefined) {
    return { label, detail: t('desktop.update.downloadDetail', { percent: state.percent ?? 0, version: state.version }) }
  }
  return { label, detail: state.version === undefined
    ? label
    : t('desktop.update.versionDetail', { label, version: state.version }) }
}

/**
 * Render update status with connection-indicator geometry and brand-blue labels, including retries.
 * @param props - Connection priority, sidebar width, and localized bridge-failure copy.
 * @returns Desktop-only status beside the account button, or nothing in browsers.
 */
export function DesktopUpdateIndicator({ wide, hidden, t, view, onOpen }: {
  wide: boolean
  hidden: boolean
  t: SettingsTranslate
  view: DesktopUpdateView
  onOpen: () => void
}) {
  const { presentation: state, failed, opening } = view
  if (!wide || hidden || (!failed && (state === undefined || (state.phase === 'idle' && state.configurationError === undefined)))) return null
  const retryLabel = t('desktop.update.retry')
  const copy = state === undefined ? { label: retryLabel, detail: retryLabel } : updateCopy(state, t)
  const label = failed ? retryLabel : copy.label
  const error = failed || state?.phase === 'error' || state?.configurationError !== undefined
  const busy = opening || (state !== undefined && state.configurationError === undefined && BUSY_PHASES.has(state.phase))
  const disabled = opening || (busy && state?.phase !== 'downloading')
  const downloading = !error && state?.phase === 'downloading'
  return <Tooltip label={failed ? retryLabel : copy.detail} side="top">
    <button type="button" className={css.indicator}
      aria-label={label} aria-disabled={disabled} onClick={() => { if (!disabled) onOpen() }}>
      <span className={css.icon} aria-hidden="true">
        {error ? <span className={css.errorDot} />
          : downloading ? <DownloadProgressRing percent={state.percent ?? 0} />
            : busy ? <IconLoadingOutlineRegular className={css.spinner} size={14} /> : <IconDownloadOutlineRegular size={14} />}
      </span>
      <span className={downloading ? css.progress : undefined}>{label}</span>
    </button>
  </Tooltip>
}

type GithubUpdateRowProps = PropsRuntime<'settings.general.group.updates.item'> & PropsLocale<'settings'>
  & Pick<InjectFace<SettingsRootInjected>, 'useDesktopUpdate' | 'openDesktopUpdate'>

/**
 * Display the fork's published update source and its most recent visible result.
 * @param props - Localized copy, Desktop update observation and explicit check action.
 * @returns The GitHub source row, or nothing when the Desktop uses a different feed.
 */
export function DesktopGithubUpdateRow({ useDesktopUpdate, openDesktopUpdate, t }: GithubUpdateRowProps) {
  const { presentation, opening, failed } = useDesktopUpdate(value => value)
  if (presentation?.github === undefined) return null
  const { repository, installedVersion, checkedAt } = presentation.github
  let status = t('desktop.update.automatic')
  let action = t('desktop.update.checkNow')
  let actionDisabled = opening || presentation.phase === 'checking'
  if (opening || presentation.phase === 'checking') {
    status = t('desktop.update.checking')
  } else if (failed) {
    status = t('desktop.update.checkFailed')
    action = t('desktop.update.retry')
  } else if (presentation.phase === 'error') {
    status = updateCopy(presentation, t).detail
    action = t('desktop.update.retry')
  } else if (presentation.phase === 'downloading') {
    status = updateCopy(presentation, t).detail
    action = t('desktop.update.progress', { percent: presentation.percent ?? 0 })
  } else if (presentation.phase === 'verifying' || presentation.phase === 'installing') {
    status = updateCopy(presentation, t).label
    action = status
    actionDisabled = true
  } else if (presentation.phase === 'ready') {
    status = updateCopy(presentation, t).detail
    action = t('desktop.update.ready')
  } else if (presentation.phase === 'available') {
    status = updateCopy(presentation, t).detail
    action = t('desktop.update.viewUpdate')
  } else if (checkedAt !== undefined) {
    status = t('desktop.update.upToDate')
  }

  return <div className={rowCss.row} role="group" aria-label={t('desktop.update.source')}>
    <div className={rowCss.rowText}>
      <div className={rowCss.title}>{t('desktop.update.githubSource', { repository })}</div>
      <div className={rowCss.description}>{t('general.currentVersion', { version: installedVersion })}</div>
      <div className={rowCss.description} role="status">{status}</div>
      {checkedAt !== undefined && <div className={rowCss.description}>
        {t('desktop.update.lastCheck', { time: new Date(checkedAt).toLocaleString() })}
      </div>}
    </div>
    <Button variant="outline" disabled={actionDisabled} onClick={openDesktopUpdate}>{action}</Button>
  </div>
}

type BadgeProps = PropsRuntime<'sidebar.toggle.badge'> & PropsLocale<'settings'>
  & Pick<InjectFace<SettingsRootInjected>, 'useDesktopUpdate' | 'useConnectionState'>

/**
 * @param props - Framework-bound carrier and connection state.
 * @returns A non-interactive brand-blue notification on the sidebar expand button.
 */
export function DesktopUpdateBadge({ useDesktopUpdate, useConnectionState, t }: BadgeProps) {
  const { presentation: state, failed } = useDesktopUpdate(value => value)
  const connection = useConnectionState(value => value)
  if (((connection === 'disconnected' || connection === 'connecting') && state?.phase !== 'installing')
    || (!failed && (state === undefined || (state.phase === 'idle' && state.configurationError === undefined)))) return null
  const retryLabel = t('desktop.update.retry')
  const copy = state === undefined ? { label: retryLabel, detail: retryLabel } : updateCopy(state, t)
  const label = failed ? retryLabel : copy.label
  return <Tooltip label={failed ? label : copy.detail} side="right">
    <span role="img" aria-label={label} className={css.badge} />
  </Tooltip>
}

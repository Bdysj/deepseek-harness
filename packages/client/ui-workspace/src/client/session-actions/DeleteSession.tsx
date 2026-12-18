/** Confirmation for permanently deleting a Session: what it removes, what it stops, and what stays. */
import { useCallback, useEffect, useState } from 'react'
import type { SessionActivity, WorkspaceSessionDeletionDescription } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { Button, fileSizeText, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  SessionDeleteConfirmInjected, SessionDeleteConfirmProps, SessionDeleteConfirmRequest,
} from '../contract/slots.ts'
import { SessionActivityList } from './SessionActivityList.tsx'
import { playSessionDeleteEffect, type SessionDeleteEffectRun } from '../delete-effects/player.ts'
import browserCss from '../rows/WorkspaceBrowser.module.css'

/**
 * The `shell.overlay` entry: nothing while no deletion was asked for, otherwise
 * one dialog per request (keyed by the Session).
 * @param props - the request hook, its settlement, the Host calls, and the locale seat.
 * @returns the open dialog, or null.
 */
export function SessionDeleteConfirmDialog({
  useDeleteRequest, settleSessionDelete, describeSessionDeletion, deleteSession, deleteEffect, t,
}: SessionDeleteConfirmProps) {
  const request = useDeleteRequest(pending => pending)
  if (request === null) return null
  return (
    <DeleteConfirmForm
      key={request.sessionId}
      request={request}
      describeSessionDeletion={describeSessionDeletion}
      deleteSession={deleteSession}
      deleteEffect={deleteEffect}
      onSettle={settleSessionDelete}
      t={t}
    />
  )
}

/** Why the dialog shows a failure line. */
type Failure = 'describeFailed' | 'inUse' | 'failed'

/** One request's dialog: the description, in-flight state, and failure die with it. */
function DeleteConfirmForm({ request, describeSessionDeletion, deleteSession, deleteEffect, onSettle, t }: {
  request: SessionDeleteConfirmRequest
  onSettle: () => void
  t: SessionDeleteConfirmProps['t']
} & Pick<SessionDeleteConfirmInjected, 'describeSessionDeletion' | 'deleteSession' | 'deleteEffect'>) {
  const { sessionId, displayTitle } = request
  const [description, setDescription] = useState<WorkspaceSessionDeletionDescription | null>(null)
  const [activity, setActivity] = useState<readonly SessionActivity[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const lifetime = new AbortController()
    describeSessionDeletion(sessionId, lifetime.signal).then((value) => {
      if (!lifetime.signal.aborted) setDescription(value)
    }, () => {
      if (!lifetime.signal.aborted) setFailure('describeFailed')
    })
    return () => { lifetime.abort() }
  }, [describeSessionDeletion, sessionId])
  const close = useCallback((): void => {
    if (!deleting) onSettle()
  }, [deleting, onSettle])
  const confirm = useCallback((): void => {
    setDeleting(true)
    setFailure(null)
    const run = startEffect(deleteEffect(), displayTitle, description, t('deleteSession.pending'))
    if (run !== undefined) {
      setPlaying(true)
      void run.finished.then(() => { setPlaying(false) })
    }
    const remove = (): void => {
      void deleteSession(sessionId, activity !== null).then((outcome) => {
        setDeleting(false)
        if (outcome.kind === 'deleted') {
          onSettle()
          return
        }
        run?.cancel()
        if (outcome.kind === 'active') setActivity(outcome.activity)
        else setFailure(outcome.kind)
      })
    }
    // With an effect, the Session is removed once the effect hides the window, so the list changes behind it.
    if (run === undefined) remove()
    else void run.covered.then(remove)
  }, [activity, deleteEffect, deleteSession, description, displayTitle, onSettle, sessionId, t])
  return (
    <Modal
      open={!playing}
      onClose={close}
      closeLabel={t('close')}
      title={t('deleteSession.title')}
      description={t('deleteSession.desc', { title: displayTitle })}
      footer={(
        <>
          <Button variant="outline" disabled={deleting} onClick={close}>{t('cancel')}</Button>
          <Button
            variant="outline"
            className={browserCss.deleteAction}
            disabled={deleting || description?.supported !== true}
            onClick={confirm}
          >
            {t(activity === null ? 'deleteSession.action' : 'deleteSession.stopAction')}
          </Button>
        </>
      )}
    >
      {description?.supported === true && (
        <>
          <div className={browserCss.deleteStatus}>{t('deleteSession.contents')}</div>
          <ul className={browserCss.archiveActivity} aria-label={t('deleteSession.contents')}>
            <li>{t('deleteSession.history')}</li>
            {description.descendants > 0 && (
              <li>{t(`deleteSession.descendants.${description.descendants === 1 ? 'one' : 'other'}`, { n: description.descendants })}</li>
            )}
            {description.scratchFiles > 0 && (
              <li>
                {t(`deleteSession.scratch.${description.scratchFiles === 1 ? 'one' : 'other'}`, {
                  n: description.scratchFiles, size: fileSizeText(description.scratchBytes),
                })}
              </li>
            )}
          </ul>
        </>
      )}
      {activity !== null && (
        <>
          <div className={browserCss.deleteStatus}>{t('deleteSession.active')}</div>
          <SessionActivityList activity={activity} t={t} />
        </>
      )}
      {description === null && failure === null && <div className={browserCss.deleteStatus} role="status">{t('deleteSession.loading')}</div>}
      {description?.supported === false && <div className={browserCss.renameError} role="alert">{t('deleteSession.unsupported')}</div>}
      {deleting && <div className={browserCss.deleteStatus} role="status">{t('deleteSession.pending')}</div>}
      {failure !== null && <div className={browserCss.renameError} role="alert">{t(`deleteSession.${failure}`)}</div>}
    </Modal>
  )
}

/**
 * Start the chosen deletion effect, if any.
 * @param choice - effect and sound choice; undefined plays nothing.
 * @param title - Session title drawn into the animation.
 * @param description - what the deletion removes, drawn as counts; null before it loads.
 * @param statusText - progress line shown at the bottom of the cover.
 * @returns the running effect, or undefined when none plays.
 */
function startEffect(
  choice: ReturnType<SessionDeleteConfirmInjected['deleteEffect']>,
  title: string,
  description: WorkspaceSessionDeletionDescription | null,
  statusText: string,
): SessionDeleteEffectRun | undefined {
  if (choice === undefined) return undefined
  const supported = description?.supported === true ? description : undefined
  return playSessionDeleteEffect({
    effect: choice.effect,
    sound: choice.sound,
    statusText,
    subject: {
      title,
      descendants: supported?.descendants ?? 0,
      scratchFiles: supported?.scratchFiles ?? 0,
      scratchSize: supported !== undefined && supported.scratchBytes > 0 ? fileSizeText(supported.scratchBytes) : '',
    },
  })
}

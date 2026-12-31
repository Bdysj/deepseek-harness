/** Inline message forks. Reading another branch never writes to the workspace. */
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRuntime, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useEffect, useState } from 'react'
import css from './BranchEditor.module.css'

const NS = 'deliverables.branch'
const zh = {
  edit: '编辑并创建分支', cancel: '取消', retry: '重新检查', send: '重新发送', keep: '保留当前文件并发送',
  restore: '恢复并重新发送', busy: '工作区有任务在执行，请结束后重新检查。', loading: '正在检查文件…',
  conflict: '检测到其他修改，已保护当前文件。', failed: '操作未完成，请检查工作区并重新加载。',
  partial: '部分操作未被记录，恢复只涉及下方文件。', files: '文件变化', branches: '对话分支',
  previous: '上一个分支', next: '下一个分支', preview: '预览此分支的代码', switch: '恢复此分支的代码',
  undo: '预览撤销恢复', undoNow: '撤销上次恢复', back: '返回编辑', viewing: '正在查看历史分支，文件未切换。',
  unsupported: '此消息包含暂不支持重新发送的内容。', images: '保留图片', diff: '差异预览（最多 100 行）',
  incomplete: '未确认重新发送是否成功，请检查新分支及文件状态。', interrupted: '上次恢复中断，请先检查恢复记录。',
  storage: '本地历史', protected: '已保护', saved: '文件已恢复。', original: '保留原对话和后续消息。',
}
type Key = keyof typeof zh
const en: Record<Key, string> = {
  edit: 'Edit and branch', cancel: 'Cancel', retry: 'Check again', send: 'Resend', keep: 'Keep files and send',
  restore: 'Restore and resend', busy: 'This workspace is busy. Check again when tasks finish.', loading: 'Checking files…',
  conflict: 'Other edits detected. Current files are protected.', failed: 'Could not finish. Check your files and reload.',
  partial: 'Some actions were untracked. Only listed files can be restored.', files: 'File changes', branches: 'Branches',
  previous: 'Previous branch', next: 'Next branch', preview: 'Preview branch files', switch: 'Restore branch files',
  undo: 'Preview undo', undoNow: 'Undo last restore', back: 'Back to editing', viewing: 'Viewing another branch. Files have not switched.',
  unsupported: 'This message includes content that cannot be resent.', images: 'Images retained', diff: 'Diff preview (up to 100 lines)',
  incomplete: 'Check the new branch and your files before retrying.', interrupted: 'Recovery was interrupted. Review the undo plan.',
  storage: 'Local history', protected: 'Protected', saved: 'Files restored.', original: 'The original chat and later messages stay available.',
}
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'deliverables.branch': Key
  }
}

type Mode = 'restore' | 'keep' | 'switch' | 'undo'
interface Plan {
  files: { file: string; conflict: boolean; diff?: string }[]
  revision: string
  active: string
  branches: SessionId[]
  text: string
  busy: boolean
  partial: boolean
  supported: boolean
  undo: boolean
  bytes: number
  images: number
}
type Props = PropsRuntime<'conversation.chat.user-actions'> & PropsLocale<typeof NS> & { open: (id: SessionId) => void }

function BranchEditor({ sessionId, messageId, editing, setEditing, open, t, useAccess, useSessions }: Props) {
  const [mode, setMode] = useState<Mode>('restore')
  const [plan, setPlan] = useState<Plan>()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState<Key>()
  const [pending, setPending] = useState(false)
  const [ticket, setTicket] = useState(0)
  const denied = useAccess('session/fork') === false
  const noSend = useAccess('session/prompt') === false
  const origin = useSessions(s => s.byId[sessionId]?.origin)
  const submit = async (action: string, choice: Mode, signal?: AbortSignal, index?: number) => {
    const response = await fetch('api/changes.branch', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-Branch': '1' },
      body: JSON.stringify({ action, session: sessionId, message: messageId, mode: choice, text: draft, index, revision: plan?.revision }),
      signal: signal ?? null,
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.reason)
    return result
  }
  const failed = (reason: unknown) => {
    const key = reason instanceof Error ? reason.message : ''
    setError(key === 'conflict' || key === 'busy' || key === 'incomplete' || key === 'interrupted' ? key : 'failed')
  }
  useEffect(() => {
    if (!editing) return
    const controller = new AbortController()
    setError(undefined)
    setPlan(undefined)
    void submit('preview', mode, controller.signal).then((value: Plan) => {
      if (!controller.signal.aborted) {
        setPlan(value)
        setDraft(old => old ?? value.text)
      }
    }).catch((reason: unknown) => { if (!controller.signal.aborted) failed(reason) })
    return () => { controller.abort() }
  }, [editing, sessionId, messageId, mode, ticket])
  if (!setEditing || denied || noSend || origin === 'side' || origin === 'subagent') return null
  if (!editing) return <button className={css.edit} title={t('edit')} aria-label={t('edit')}
    onClick={() => { setEditing(true) }}><IconEditOutlineRegular size={16} /></button>
  const save = async (choice: Mode) => {
    if (pending) return
    setPending(true)
    try {
      const result = await submit('apply', choice)
      if (result.child) open(result.child)
      else { setMode('restore'); setTicket(n => n + 1) }
    } catch (reason) { failed(reason) }
    finally { setPending(false) }
  }
  const diff = async (index: number) => {
    setPending(true)
    try {
      const next: Plan = await submit('detail', mode, undefined, index)
      if (next.revision !== plan?.revision) throw Error('conflict')
      setPlan(next)
    } catch (reason) { failed(reason) }
    finally { setPending(false) }
  }
  const conflict = plan?.files.some(file => file.conflict)
  const position = plan?.branches.indexOf(sessionId) ?? -1
  const previous = plan?.branches[position - 1]
  const next = plan?.branches[position + 1]
  const blocked = pending || !!error || plan?.busy
  const changed = !!plan?.files.length
  return <div className={css.editor} data-branch-editor="">
    {mode === 'restore' && draft !== undefined && <textarea value={draft} rows={4} aria-label={t('edit')} disabled={pending}
      onChange={(event) => { setDraft(event.target.value) }} />}
    {error && <div role="alert">{t(error)}</div>}
    {!plan && !error && <span>{t('loading')}</span>}
    {plan && <>
      <div className={css.line}>
        {position >= 0 && plan.branches.length > 1 && <>
          {t('branches')}
          <button disabled={pending || position === 0} aria-label={t('previous')}
            onClick={() => { if (previous) open(previous) }}>‹</button>
          {position + 1} / {plan.branches.length}
          <button disabled={pending || position + 1 === plan.branches.length} aria-label={t('next')}
            onClick={() => { if (next) open(next) }}>›</button>
          {plan.active !== sessionId && mode === 'restore' && <>
            {t('viewing')} <button disabled={pending} onClick={() => { setMode('switch') }}>{t('preview')}</button>
          </>}
        </>}
        {plan.undo && mode !== 'undo' && <button disabled={pending} onClick={() => { setMode('undo') }}>{t('undo')}</button>}
      </div>
      {mode === 'restore' && <small>{t('original')} {plan.images > 0 && t('images') + ' ' + String(plan.images)}</small>}
      {plan.busy && <div>{t('busy')}</div>}
      {plan.partial && <div>{t('partial')}</div>}
      {conflict && <div>{t('conflict')}</div>}
      {changed && <details open={conflict}>
        <summary>{t('files')} · {plan.files.length}</summary>
        {plan.files.map((file, index) => <div key={file.file}>
          <button disabled={pending} onClick={() => { void diff(index) }}>{file.file} {file.conflict && t('protected')}</button>
          {file.diff && <><small>{t('diff')}</small><pre>{file.diff}</pre></>}
        </div>)}
      </details>}
      {mode === 'restore' && !plan.supported && <div>{t('unsupported')}</div>}
    </>}
    <div className={css.line}>
      {plan && <small>{t('storage')} · {(plan.bytes / 1048576).toFixed(1)} MB</small>}
      <button disabled={pending} onClick={() => { setEditing(false) }}>{t('cancel')}</button>
      {error === 'interrupted' && <button onClick={() => { setMode('undo') }}>{t('undo')}</button>}
      {(error || plan?.busy) && <button disabled={pending} onClick={() => { setTicket(n => n + 1) }}>{t('retry')}</button>}
      {mode !== 'restore' && <button disabled={pending} onClick={() => { setMode('restore') }}>{t('back')}</button>}
      {plan && mode === 'restore' && plan.supported && <>
        {(changed || plan.partial) && <button disabled={blocked || !draft?.trim()} onClick={() => { void save('keep') }}>{t('keep')}</button>}
        {!conflict && (changed || !plan.partial) && <button className={css.primary} disabled={blocked || !draft?.trim()}
          onClick={() => { void save('restore') }}>{t(changed ? 'restore' : 'send')}</button>}
      </>}
      {plan && mode !== 'restore' && <button className={css.primary} disabled={blocked || conflict}
        onClick={() => { void save(mode) }}>{t(mode === 'undo' ? 'undoNow' : 'switch')}</button>}
    </div>
  </div>
}

/** Register the editor in durable message actions.
 * @param ctx - Workspace navigation and chat slots.
 */
export function registerBranchEditor(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja: en, es: en, de: en, fr: en, ru: en, pt: en }))
  ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
    name: 'conversation.chat.user-actions', id: 'branch', locale: NS,
    inject: () => ({ open: (id: SessionId) => { ctx.uiWorkspace.openSession(id) } }),
  }, BranchEditor))
}

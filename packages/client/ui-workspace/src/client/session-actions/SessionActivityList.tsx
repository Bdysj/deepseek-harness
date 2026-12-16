/** The running work a Session confirmation stops, one line per reported family. */
import type { SessionActivity } from '@deepseek-ai/dsh-api-workspace-controller/client'
// Type-only: the family keys each provider merges; a key this program did not compile takes the generic line.
import type {} from '@deepseek-ai/dsh-agent/types'
import type {} from '@deepseek-ai/dsh-jobs/view'
import type {} from '@deepseek-ai/dsh-schedule/client'
import type {} from '@deepseek-ai/dsh-subagent/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import browserCss from '../rows/WorkspaceBrowser.module.css'

/**
 * List the work that will be stopped.
 * @param props - the Host's report in family order, and the locale seat.
 * @returns the labelled list.
 */
export function SessionActivityList({ activity, t }: {
  activity: readonly SessionActivity[]
  t: PropsLocale<'workspace'>['t']
}) {
  return (
    <ul className={browserCss.archiveActivity} aria-label={t('archive.confirm.activity')}>
      {activity.map((entry, index) => (
        <li key={`${entry.kind}-${String(index)}`}>{activityLine(entry, t)}</li>
      ))}
    </ul>
  )
}

/**
 * One family's line: its count and the items' labels (ids when a family
 * carries no label). A family this dictionary does not know — a provider
 * merged into the kind map — falls through to the generic line.
 */
function activityLine(entry: SessionActivity, t: PropsLocale<'workspace'>['t']): string {
  const items = entry.items ?? []
  const n = items.length
  const names = items.map(item => item.label ?? item.id).join(t('archive.confirm.listSeparator'))
  const plural = n === 1 ? 'one' : 'other'
  switch (entry.kind) {
    case 'turn': return t('archive.confirm.turn')
    case 'subagent': return t(`archive.confirm.subagents.${plural}`, { n, names })
    case 'job': return t(`archive.confirm.jobs.${plural}`, { n, names })
    case 'schedule': return t(`archive.confirm.schedules.${plural}`, { n, names })
    default: return t(`archive.confirm.other.${plural}`, { kind: entry.kind, n })
  }
}

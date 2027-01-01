import { expect, it } from 'vitest'
import { display } from '../src/client/automatic.tsx'

function work(total: number, team = false, stages = 1) {
  return { team, since: 1, entries: [], done: 0, children: [], activity: { since: 1, ended: 0, phase: 'read' as const, stages },
    brief: { id: 'plan', title: 'Plan', updated: 1, done: 0, total, progress: 0 } }
}

it('shows the team view before any task and chooses one view by leaf count', () => {
  expect(display(work(0, true), undefined, 0)).toBe('panel')
  expect(display(work(2), undefined, 1)).toBe('hidden')
  expect(display(work(3), undefined, 1)).toBe('strip')
  expect(display(work(5), undefined, 1)).toBe('strip')
  expect(display(work(6), undefined, 1)).toBe('panel')
})

it('keeps repeated reads quiet and uses elapsed time only with activity evidence', () => {
  expect(display(work(0), undefined, 1000)).toBe('hidden')
  expect(display(work(0, false, 2), undefined, 90)).toBe('strip')
  expect(display(work(1), undefined, 300)).toBe('panel')
})

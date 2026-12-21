// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { formatTokenGoalMillions, parseTokenGoalMillions, TOKEN_GOAL_MAX } from '../src/chat-settings.ts'
import { turnPowerReading } from '../src/client/chat/DeepshitTurnPowerMeter.tsx'
import { TurnUsagePanel } from '../src/client/chat/TurnUsagePanel.tsx'
import type { TurnTokenUsage } from '../src/client/contract/chat-nodes.ts'
import { en, zh } from '../src/client/locale.ts'

const t = makeTranslate(en, commonEn)
const tZh = makeTranslate(zh, commonZh)

afterEach(cleanup)

describe('token goal millions helpers', () => {
  it('formats and parses million-unit inputs without losing integer trailing zeros', () => {
    expect(formatTokenGoalMillions(100_000_000)).toBe('100')
    expect(formatTokenGoalMillions(10_000_000)).toBe('10')
    expect(formatTokenGoalMillions(2_500_000)).toBe('2.5')
    expect(formatTokenGoalMillions(500_000)).toBe('0.5')
    expect(formatTokenGoalMillions(12_050_000)).toBe('12.05')
    expect(formatTokenGoalMillions(4)).toBe('0.000004')

    expect(parseTokenGoalMillions('100', 1_000, TOKEN_GOAL_MAX)).toBe(100_000_000)
    expect(parseTokenGoalMillions('0.5', 1_000, TOKEN_GOAL_MAX)).toBe(500_000)
    expect(parseTokenGoalMillions('2.5', 1_000, TOKEN_GOAL_MAX)).toBe(2_500_000)
    expect(parseTokenGoalMillions('0.001', 1_000, TOKEN_GOAL_MAX)).toBe(1_000)
    expect(parseTokenGoalMillions('', 1_000, TOKEN_GOAL_MAX)).toBeNull()
    expect(parseTokenGoalMillions('0', 1_000, TOKEN_GOAL_MAX)).toBeNull()
    expect(parseTokenGoalMillions('-2', 1_000, TOKEN_GOAL_MAX)).toBeNull()
    expect(parseTokenGoalMillions('1e15', 1_000, TOKEN_GOAL_MAX)).toBeNull()
  })
})

describe('turnPowerReading', () => {
  it('maps single-turn tokens continuously across five intensity bands including fractional values', () => {
    expect(turnPowerReading(2_400)).toMatchObject({ lv: 1, tremble: 'none', blackout: false })
    expect(turnPowerReading(48_200)).toMatchObject({ lv: 2, tremble: 'none', blackout: false })
    expect(turnPowerReading(260_000)).toMatchObject({ lv: 3, tremble: 'none', blackout: false })
    const midTier4 = turnPowerReading(1_000_000)
    expect(midTier4.lv).toBe(4)
    expect(midTier4.score).toBeCloseTo(3.5, 2)
    expect(midTier4.tremble).toBe('med')
    expect(midTier4.blackout).toBe(false)
    const blackout = turnPowerReading(7_326_765)
    expect(blackout.lv).toBe(5)
    expect(blackout.score).toBeCloseTo(4.81, 1)
    expect(blackout.tremble).toBe('high')
    expect(blackout.blackout).toBe(true)
    expect(turnPowerReading(20_000_000).score).toBe(5)
  })

  it('scales every intensity tier proportionally when a custom single-turn maximum is configured', () => {
    const maxedAtOneMillion = turnPowerReading(1_000_000, 1_000_000)
    expect(maxedAtOneMillion).toMatchObject({ lv: 5, score: 5, tremble: 'high', blackout: true })
    const midTier4AtOneMillion = turnPowerReading(100_000, 1_000_000)
    expect(midTier4AtOneMillion.lv).toBe(4)
    expect(midTier4AtOneMillion.score).toBeCloseTo(3.5, 2)
    expect(midTier4AtOneMillion.tremble).toBe('med')
    expect(midTier4AtOneMillion.blackout).toBe(false)
    const tinyGoal = turnPowerReading(3, 6)
    expect(Number.isFinite(tinyGoal.score)).toBe(true)
  })
})

describe('TurnUsagePanel', () => {
  it('shows a heartbeat wave icon, total, and quip pill and opens the power-plant dialog on click', () => {
    const usage: TurnTokenUsage = {
      uncachedInputTokens: 5_060,
      cacheReadTokens: 4_940,
      cacheWriteTokens: 0,
      outputTokens: 5_800,
      reasoningTokens: 42,
      totalTokens: 15_800,
      routes: [{ provider: 'deepseek', model: 'deepseek-chat' }],
    }
    const view = render(<TurnUsagePanel usage={usage} t={t} />)

    const trigger = view.getByRole('button', { name: 'Usage 15.8K tok' })
    expect(trigger.querySelector('canvas[data-deepshit-turn-icon="2"]')).not.toBeNull()
    expect(trigger.getAttribute('data-turn-tier')).toBe('2')
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.textContent).toContain('Usage 15.8K tok')
    expect(trigger.textContent).toContain('Fan on')
    expect(view.queryByRole('dialog')).toBeNull()

    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const dialog = view.getByRole('dialog')
    expect(dialog.getAttribute('aria-label')).toBe('Turn usage')
    // Portaled out of the trigger's row, with a heading row carrying the total.
    expect(dialog.parentElement).toBe(document.body)
    expect(dialog.firstChild?.textContent).toBe('Turn usage15,800 tok')
    const stage = dialog.querySelector('[data-deepshit-turn-stage="2"]') as HTMLElement
    expect(stage).toBeTruthy()
    expect(stage.querySelector('canvas')).not.toBeNull()
    expect(stage.textContent).toContain('Desk sprint · fan spin')
    const details = dialog.querySelector('[data-turn-usage-details]') as HTMLElement
    expect(details).toBeTruthy()
    expect(details.textContent).toContain('Provider / modeldeepseek/deepseek-chat')
    expect(details.textContent).toContain('Cache hit49.4%')
    expect(details.textContent).toContain('Uncached input5,060 tok')
    expect(details.textContent).toContain('Cached input4,940 tok')
    expect(details.textContent).toContain('Cache write0 tok')
    expect(details.textContent).toContain('Output5,800 tok (42 tok reasoning)')
    expect(details.textContent).not.toContain('Total')
  })

  it('omits unavailable optional facts instead of inventing values', () => {
    const usage: TurnTokenUsage = {
      uncachedInputTokens: 120,
      outputTokens: 30,
      totalTokens: 150,
    }
    const view = render(<TurnUsagePanel usage={usage} t={t} />)

    const trigger = view.getByRole('button', { name: 'Usage 150 tok' })
    expect(trigger.querySelector('canvas[data-deepshit-turn-icon="1"]')).not.toBeNull()
    fireEvent.click(trigger)
    expect(view.queryByText('Provider / model')).toBeNull()
    expect(view.queryByText('Cache hit')).toBeNull()
    expect(view.queryByText('Cached input')).toBeNull()
    expect(view.queryByText('Cache write')).toBeNull()
    expect(view.queryByText(/Recycled cache|Fresh roast/)).toBeNull()
    expect(view.queryByText(/reasoning/)).toBeNull()
  })

  it('shows recycled cache or fresh write composition stamps when those buckets apply', () => {
    const recycled = render(<TurnUsagePanel usage={{
      uncachedInputTokens: 1_000,
      cacheReadTokens: 99_000,
      outputTokens: 500,
      totalTokens: 100_500,
    }} t={t} />)
    fireEvent.click(recycled.getByRole('button', { name: 'Usage 101K tok' }))
    expect(recycled.getByRole('dialog').textContent).toContain('Recycled cache · 99% hit')
    cleanup()

    const fresh = render(<TurnUsagePanel usage={{
      uncachedInputTokens: 200_000,
      cacheReadTokens: 100_000,
      cacheWriteTokens: 690_000,
      outputTokens: 10_000,
      totalTokens: 1_000_000,
    }} t={t} />)
    const trigger = fresh.getByRole('button', { name: 'Usage 1M tok' })
    expect(trigger.getAttribute('data-turn-tremble')).toBe('med')
    expect(trigger.textContent).toContain('Maxed out!')
    fireEvent.click(trigger)
    const stage = fresh.getByRole('dialog').querySelector('[data-deepshit-turn-stage="4"]') as HTMLElement
    expect(stage.getAttribute('data-turn-score')).toBe('3.5')
    expect(stage.textContent).toContain('Supersonic · maxed gauge')
    expect(stage.textContent).toContain('3.5 / 5.0')
    expect(stage.textContent).toContain('Fresh roast · wrote 690K')
  })

  it('uses plain high-usage guidance instead of outage wording on tier 5', () => {
    const usage: TurnTokenUsage = {
      uncachedInputTokens: 52,
      cacheReadTokens: 15_700_000,
      cacheWriteTokens: 1_500_000,
      outputTokens: 53_556,
      totalTokens: 17_253_608,
    }
    const viewZh = render(<TurnUsagePanel usage={usage} t={tZh} />)
    const triggerZh = viewZh.getByRole('button', { name: '用量 17.3M tok' })
    expect(triggerZh.textContent).toContain('点亮全城!')
    fireEvent.click(triggerZh)
    const stageZh = viewZh.getByRole('dialog').querySelector('[data-deepshit-turn-stage="5"]') as HTMLElement
    expect(stageZh.textContent).toContain('核聚变发电 · 点亮全城')
    expect(stageZh.textContent).toContain('直供全城 ·')
    expect(stageZh.textContent).toContain('本轮用量非常大')
    expect(stageZh.textContent).toContain('适当开启新上下文可节约 Token')
    expect(stageZh.textContent).toContain('本轮发电火力')
    expect(stageZh.textContent).not.toMatch(/跳闸|停电|黑屏/)
    cleanup()

    const viewEn = render(<TurnUsagePanel usage={usage} t={t} />)
    const triggerEn = viewEn.getByRole('button', { name: 'Usage 17.3M tok' })
    expect(triggerEn.textContent).toContain('City lit!')
    fireEvent.click(triggerEn)
    const stageEn = viewEn.getByRole('dialog').querySelector('[data-deepshit-turn-stage="5"]') as HTMLElement
    expect(stageEn.textContent).toContain('Fusion core · city lit')
    expect(stageEn.textContent).toContain('starting a fresh context can save tokens')
    expect(stageEn.textContent).toContain('Turn power output')
  })

  it('keeps a partial cache hit below 100 in the dialog and closes on Escape or outside pointerdown', () => {
    const usage: TurnTokenUsage = {
      uncachedInputTokens: 1,
      cacheReadTokens: 999,
      outputTokens: 100,
      totalTokens: 1_100,
    }
    const view = render(<TurnUsagePanel usage={usage} t={t} />)
    const trigger = view.getByRole('button', { name: 'Usage 1.1K tok' })
    expect(trigger.getAttribute('aria-label')).toBe('Usage 1.1K tok')

    fireEvent.click(trigger)
    const dialog = view.getByRole('dialog')
    expect(dialog.textContent).toContain('Cache hit99.9%')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(trigger)
    // A pointerdown inside the panel keeps it open; one outside closes it.
    fireEvent.pointerDown(view.getByRole('dialog'))
    expect(view.queryByRole('dialog')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(view.queryByRole('dialog')).toBeNull()
  })

  it('closes on an outside click without pointerdown, as keyboard activation elsewhere fires', () => {
    const view = render(<TurnUsagePanel usage={{ uncachedInputTokens: 1, outputTokens: 1, totalTokens: 2 }} t={t} />)
    fireEvent.click(view.getByRole('button', { name: 'Usage 2 tok' }))
    fireEvent.click(view.getByRole('dialog'))
    expect(view.queryByRole('dialog')).toBeTruthy()
    fireEvent.click(document.body)
    expect(view.queryByRole('dialog')).toBeNull()
  })
})

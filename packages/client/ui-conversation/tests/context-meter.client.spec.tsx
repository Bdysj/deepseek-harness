// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createDocumentPortal } from '@deepseek-ai/dsh-client-ui-renderer/src/client/document-portal.tsx'
import { en as commonEn, zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/index.ts'
import { ContextMeter, type ContextMeterProps } from '../src/client/skeleton/ContextMeter.tsx'
import { contextOccupancy } from '../src/client/context-occupancy.ts'
import css from '../src/client/skeleton/ContextMeter.module.css'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

/** The renderer's portal into this test document, as a mounted Slot receives it. */
const Portal = createDocumentPortal(document)

const t = makeTranslate(zh, commonZh) as ContextMeterProps['t']
const tEn = makeTranslate(en, commonEn) as ContextMeterProps['t']

const BREAKDOWN = { systemTokens: 120, toolsTokens: 21_500, messageTokens: 477_000 }

const segmentClass = css.segment
if (segmentClass === undefined) throw new Error('segment class missing from ContextMeter.module.css')

function projections(values: Record<string, unknown>): ContextMeterProps['useProjection'] {
  return (key: string) => values[key]
}

function meter(values: Record<string, unknown>, translate: ContextMeterProps['t'] = t) {
  return render(<ContextMeter useProjection={projections(values)} t={translate} Portal={Portal} />)
}

describe('ContextMeter', () => {
  it('computes occupancy only when both a numerator and capacity are known', () => {
    expect(contextOccupancy({ pressureTokens: 32_000, projectedTokens: 6_000, contextWindow: 128_000 }))
      .toEqual({ percent: 5, usedTokens: 6_000, contextWindow: 128_000 })
    expect(contextOccupancy({ pressureTokens: 32_000, contextWindow: 128_000 }))
      .toEqual({ percent: 25, usedTokens: 32_000, contextWindow: 128_000 })
    expect(contextOccupancy({ pressureTokens: 32_000 })).toBeNull()
    expect(contextOccupancy({ contextWindow: 128_000 })).toBeNull()
    expect(contextOccupancy(undefined)).toBeNull()
    expect(contextOccupancy({ pressureTokens: 300_000, contextWindow: 128_000 })?.percent).toBe(100)
  })

  it('renders nothing until both pressure and capacity are known', () => {
    expect(meter({}).container.textContent).toBe('')
    expect(meter({ contextPressure: { pressureTokens: 32_000 } }).container.textContent).toBe('')
    expect(meter({ contextPressure: { contextWindow: 128_000 } }).container.textContent).toBe('')
  })

  it('shows the occupancy ring and opens the breakdown panel on click', () => {
    const view = meter({
      contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    })
    const trigger = view.getByRole('button', { name: '上下文已用 25%' })
    expect(view.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    const panel = view.queryByRole('dialog')!
    // The panel leaves the composer subtree, so its overflow clips cannot crop it.
    expect(view.container.contains(panel)).toBe(false)
    expect(document.body.contains(panel)).toBe(true)
    expect(panel.textContent).toContain('~32K / 128K')
    expect(panel.textContent).toContain('25%')
    expect(panel.textContent).toContain('上下文已用')
    expect(panel.textContent).toContain('系统提示词~120')
    expect(panel.textContent).toContain('工具定义~21.5K')
    expect(panel.textContent).toContain('对话消息~477K')
    // The occupancy bar splits into one colored segment per composition row.
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(3)
    // Clicking the trigger again toggles the panel shut.
    fireEvent.click(trigger)
    expect(view.queryByRole('dialog')).toBeNull()
  })

  it('separates estimates, expandable inventories and provider cache usage', () => {
    const view = meter({
      contextPressure: { pressureTokens: 25137, contextWindow: 128000 },
      contextBreakdown: {
        systemTokens: 51, toolsTokens: 340, messageTokens: 420,
        tools: { native: ['read'], mcp: ['mcp__docs__find'], mcpTokens: 110 },
        reminders: { skills: ['review'], skillTokens: 45, runtimeTokens: 23 },
        latestUsage: { uncachedInputTokens: 2, cacheWriteTokens: 25135, cacheReadTokens: 0, outputTokens: 39 },
      },
    })
    fireEvent.click(view.getByRole('button'))
    const panel = view.getByRole('dialog')
    expect(panel.textContent).toContain('对话消息~352')
    expect(panel.textContent).toContain('~230')
    expect(panel.textContent).toContain('~110')
    expect(panel.textContent).toContain((25135).toLocaleString())
    expect(Array.from(panel.querySelectorAll('details li'), node => node.textContent))
      .toEqual(['read', 'mcp__docs__find', 'review'])
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(6)
  })

  it('blocks another command when mounting during a compaction started elsewhere in the same chat', () => {
    const compactNow = vi.fn(async () => 'compacted' as const)
    const values = { pressureTokens: 32_000, contextWindow: 128_000 }
    const component = (compacting: boolean) => <ContextMeter
      useProjection={projections({ contextPressure: { ...values, compacting } })} t={t} Portal={Portal} compactNow={compactNow} />
    const view = render(component(true))
    fireEvent.click(view.getByRole('button', { name: '上下文已用 25%' }))
    const button = view.getByRole('button', { name: '正在压缩…' })
    expect(button.hasAttribute('disabled')).toBe(true)
    fireEvent.click(button)
    expect(compactNow).not.toHaveBeenCalled()
    view.rerender(component(false))
    expect(view.getByRole('button', { name: '立即压缩当前对话' }).hasAttribute('disabled')).toBe(false)
  })

  it('keeps a pending manual request disabled when reopened and explains empty history', async () => {
    const pending = Promise.withResolvers<'empty'>()
    const compactNow = vi.fn(() => pending.promise)
    const useProjection = projections({ contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 } })
    const view = render(<ContextMeter useProjection={useProjection} t={t} Portal={Portal} compactNow={compactNow} />)
    const trigger = view.getByRole('button', { name: '上下文已用 25%' })
    fireEvent.click(trigger)
    fireEvent.click(view.getByRole('button', { name: '立即压缩当前对话' }))
    fireEvent.click(trigger)
    fireEvent.click(trigger)
    const progress = view.getByRole('button', { name: '正在压缩…' })
    expect(progress.hasAttribute('disabled')).toBe(true)
    fireEvent.click(progress)
    expect(compactNow).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve('empty'); await pending.promise })
    expect(view.getByRole('status').textContent).toContain('暂无可压缩')
  })

  it('blocks manual compaction while busy and never reports a refused change as saved', async () => {
    const setCompactThreshold = vi.fn(async () => false)
    const compactNow = vi.fn(async () => 'compacted' as const)
    const useProjection = projections({ contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 } })
    const view = render(<ContextMeter useProjection={useProjection} t={t} Portal={Portal} busy
      compactNow={compactNow} setCompactThreshold={setCompactThreshold}
      preferences={{ status: 'ready', writable: true, revision: 7, base: {}, user: {},
        value: { enabled: true, thresholdPercent: 77 } }} />)
    fireEvent.click(view.getByRole('button', { name: '上下文已用 25%' }))
    fireEvent.click(view.getByRole('button', { name: '立即压缩当前对话' }))
    expect(compactNow).not.toHaveBeenCalled()
    const selector = view.getByRole('combobox') as HTMLSelectElement
    fireEvent.change(selector, { target: { value: 'off' } })
    expect((await view.findByRole('alert')).textContent).toContain('保存失败')
    expect(setCompactThreshold).toHaveBeenCalledWith(null, 7)
    expect(selector.value).toBe('77')
  })

  it('renders its reading tooltip outside the composer subtree', () => {
    vi.useFakeTimers()
    try {
      const view = meter({ contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 } })
      fireEvent.pointerEnter(view.getByRole('button', { name: '上下文已用 25%' }))
      act(() => { vi.advanceTimersByTime(200) })
      const tooltip = view.getByRole('tooltip')
      expect(view.container.contains(tooltip)).toBe(false)
      expect(document.body.contains(tooltip)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets each locale own the headline word order around the reading', () => {
    const values = {
      contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    }
    const zhView = meter(values)
    fireEvent.click(zhView.getByRole('button', { name: '上下文已用 25%' }))
    // The reading follows the label in Chinese and leads it in English; both
    // headers read as one sentence rather than a concatenated fragment.
    expect(zhView.queryByRole('dialog')!.textContent)
      .toMatch(/^上下文已用25%/)
    const enView = meter(values, tEn)
    fireEvent.click(enView.getByRole('button', { name: '25% of context used' }))
    expect(enView.queryByRole('dialog', { name: 'of context used' })!.textContent)
      .toMatch(/^25%of context used/)
  })

  it('draws no bar segment at zero occupancy', () => {
    const view = meter({
      contextPressure: { pressureTokens: 0, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    })
    fireEvent.click(view.getByRole('button', { name: '上下文已用 0%' }))
    const panel = view.queryByRole('dialog')!
    // `.segment` carries a min-width, so a zero-width part would still paint a
    // filled sliver over an empty context.
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(0)
    expect(panel.textContent).toContain('~0 / 128K')
  })

  it('reads the ring from the projected figure so a compaction shows at once', () => {
    // Same provider sample, a surface a compaction just shrank: the ring must
    // follow the projection rather than the sample it is anchored to.
    const view = meter({
      contextPressure: { pressureTokens: 32_000, projectedTokens: 3_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    })
    const trigger = view.getByRole('button', { name: '上下文已用 2%' })
    fireEvent.click(trigger)
    expect(view.queryByRole('dialog')!.textContent).toContain('~3K / 128K')
  })

  it('omits the composition rows while the contextBreakdown projection is absent', () => {
    const view = meter({ contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 } })
    fireEvent.click(view.getByRole('button', { name: '上下文已用 25%' }))
    const panel = view.queryByRole('dialog')!
    expect(panel.textContent).toContain('~32K / 128K')
    expect(panel.textContent).not.toContain('系统提示词')
    expect(panel.textContent).not.toContain('对话消息')
    // Without composition shares, the bar falls back to one plain segment.
    expect(panel.getElementsByClassName(segmentClass)).toHaveLength(1)
  })

  it('closes when capacity disappears and stays closed when it returns', () => {
    let values: Record<string, unknown> = {
      contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    }
    const view = render(<ContextMeter useProjection={(key: string) => values[key]} t={t} Portal={Portal} />)
    fireEvent.click(view.getByRole('button', { name: '上下文已用 25%' }))
    expect(view.queryByRole('dialog')).not.toBeNull()

    values = { contextPressure: { pressureTokens: 32_000 }, contextBreakdown: BREAKDOWN }
    view.rerender(<ContextMeter useProjection={(key: string) => values[key]} t={t} Portal={Portal} />)
    expect(view.container.textContent).toBe('')

    values = {
      contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    }
    view.rerender(<ContextMeter useProjection={(key: string) => values[key]} t={t} Portal={Portal} />)
    expect(view.getByRole('button', { name: '上下文已用 25%' }).getAttribute('aria-expanded')).toBe('false')
    expect(view.queryByRole('dialog')).toBeNull()
  })

  it('closes on outside pointerdown and Escape — but not inside clicks', () => {
    const view = meter({
      contextPressure: { pressureTokens: 32_000, contextWindow: 128_000 },
      contextBreakdown: BREAKDOWN,
    })
    const trigger = view.getByRole('button', { name: '上下文已用 25%' })
    const openPanel = () => {
      fireEvent.click(trigger)
      return view.queryByRole('dialog')!
    }
    // A pointerdown inside the panel keeps it open; outside closes it.
    const again = openPanel()
    fireEvent.pointerDown(again)
    expect(view.queryByRole('dialog')).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(view.queryByRole('dialog')).toBeNull()
    // Escape.
    openPanel()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
  })
})

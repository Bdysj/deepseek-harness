import { expect, it } from 'vitest'
import { checkedPolicy, resolveTier, tierLabel } from '../src/tiers.ts'

const tiers = [1, 2, 3, 4, 5].map(level => ({ level, provider: 'p', model: 'm', reasoningEffort: 'effort-' + String(level) }))

it('offers exactly the configured levels for all 31 nonempty menus', () => {
  for (let mask = 1; mask < 32; mask++) {
    const available = tiers.filter(t => (mask & (1 << (t.level - 1))) !== 0)
    const policy = checkedPolicy({ tiers: available.toReversed(), upgrade: true, downgrade: true })
    expect(policy.tiers).toEqual(available)
    for (const tier of tiers) {
      const select = () => resolveTier(policy, tier.level, 'initial')
      if (available.includes(tier)) expect(select().reasoningEffort).toBe(tier.reasoningEffort)
      else expect(select).toThrow()
    }
    if (available.length === 1) expect(resolveTier(policy, undefined, 'initial').routing?.level).toBe(available[0]?.level)
    else expect(() => resolveTier(policy, undefined, 'initial')).toThrow()
  }
})

it.each([true, false])('enforces upgrade and downgrade independently when upgrade is %s', (upgrade) => {
  for (const downgrade of [true, false]) {
    const policy = checkedPolicy({ tiers, upgrade, downgrade })
    const change = (level: number) => resolveTier(policy, level, 'continuation', 3)
    expect(change(3).routing?.level).toBe(3)
    if (upgrade) expect(tierLabel(change(5))).toBe('L3 → L5 · p/m · effort-5')
    else expect(() => change(5)).toThrow()
    if (downgrade) expect(change(1).routing?.level).toBe(1)
    else expect(() => change(1)).toThrow()
  }
})

it('refuses malformed menus and preserves the historical effort after edits', () => {
  const base = { upgrade: true, downgrade: false }
  expect(() => checkedPolicy({ ...base, tiers: [] })).toThrow()
  expect(() => checkedPolicy({ ...base, tiers: tiers.concat(tiers) })).toThrow()
  const menu = checkedPolicy({ ...base, tiers })
  const first = resolveTier(menu, 2, 'initial')
  const updated = resolveTier({ ...menu, tiers: [{ level: 2, provider: 'other', model: 'new' }] }, 2, 'initial')
  expect(first.routing?.revision).not.toBe(updated.routing?.revision)
  expect(first.reasoningEffort).toBe('effort-2')
  expect(updated.reasoningEffort).toBeUndefined()
})

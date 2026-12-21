import { describe, expect, it } from 'vitest'
import { GCM_RANDOM_NONCE_EXPONENT, KEY_STATES, keyUsageDays, nonceCollisionLog2, simulateLifecycle } from './lifecycle.js'

// Expected numbers below are worked out by hand from the model's rules (stated in lifecycle.js) or computed
// independently in Python (the birthday estimates); they are not read back from the implementation.
const BASE = { scenario: 'routine', days: 365, cryptoperiodDays: 90, messagesPerDay: 1_000_000, nonceLimitExponent: 32, compromiseDay: 200, rotate: 'schedule', rewrap: false }
const pick = (sim, fields) => sim.keys.map(key => Object.fromEntries(fields.map(field => [field, key[field]])))

describe('key lifecycle model (SP 800-57 Part 1 Rev. 5 states)', () => {
  it('rotates on schedule with a 7-day pre-activation lead and keeps old keys to decrypt', () => {
    const sim = simulateLifecycle(BASE)
    // Activations every 90 days: 0, 90, 180, 270, 360; successors generated 7 days ahead.
    expect(pick(sim, ['kid', 'generated', 'activated', 'deactivated', 'state', 'encryptions'])).toEqual([
      { kid: 'k1', generated: 0, activated: 0, deactivated: 90, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k2', generated: 83, activated: 90, deactivated: 180, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k3', generated: 173, activated: 180, deactivated: 270, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k4', generated: 263, activated: 270, deactivated: 360, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k5', generated: 353, activated: 360, deactivated: null, state: 'active', encryptions: 5e6 },
    ])
    expect(sim.totalMessages).toBe(365e6)
    expect(sim.keys.reduce((sum, key) => sum + key.encryptions, 0)).toBe(365e6)
    expect(sim.checks.cryptoperiod).toEqual([])
    expect(sim.checks.budget).toEqual([])
    expect(sim.checks.maxBudgetUsage).toBeCloseTo(90e6 / 2 ** 32, 12)
    expect(sim.checks.retainedKeys).toEqual(['k1', 'k2', 'k3', 'k4'])
    expect(sim.keys[1].segments).toEqual([{ state: 'pre-activation', from: 83, to: 90 }, { state: 'active', from: 90, to: 180 }, { state: 'deactivated', from: 180, to: 365 }])
    for (const event of sim.events) if (event.to) expect(KEY_STATES).toContain(event.to)
    // Deterministic: the same settings give the same timeline.
    expect(JSON.stringify(simulateLifecycle(BASE))).toBe(JSON.stringify(sim))
  })

  it('re-wrapping moves old data to the new key so retired keys can be destroyed', () => {
    const sim = simulateLifecycle({ ...BASE, rewrap: true })
    expect(pick(sim, ['kid', 'state', 'destroyed', 'protectedMessages'])).toEqual([
      { kid: 'k1', state: 'destroyed', destroyed: 91, protectedMessages: 0 },
      { kid: 'k2', state: 'destroyed', destroyed: 181, protectedMessages: 0 },
      { kid: 'k3', state: 'destroyed', destroyed: 271, protectedMessages: 0 },
      { kid: 'k4', state: 'destroyed', destroyed: 361, protectedMessages: 0 },
      { kid: 'k5', state: 'active', destroyed: null, protectedMessages: 365e6 },
    ])
    expect(sim.checks.retainedKeys).toEqual([])
  })

  it('flags a key used past its cryptoperiod when rotation is off', () => {
    const sim = simulateLifecycle({ ...BASE, rotate: 'never' })
    expect(sim.keys).toHaveLength(1)
    expect(sim.checks.cryptoperiod).toEqual([{ kid: 'k1', activeDays: 365, overBy: 275, day: 90 }])
    expect(sim.events.find(event => event.type === 'cryptoperiod-exceeded')).toMatchObject({ day: 90, kid: 'k1' })
  })

  it('compromise: emergency rotation and exposure without re-wrapping', () => {
    const sim = simulateLifecycle({ ...BASE, scenario: 'compromise' })
    // k3 is active from day 180; on day 200 it has encrypted 20 days of traffic. k4 starts the same day.
    expect(pick(sim, ['kid', 'activated', 'compromised', 'state', 'encryptions'])).toEqual([
      { kid: 'k1', activated: 0, compromised: null, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k2', activated: 90, compromised: null, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k3', activated: 180, compromised: 200, state: 'compromised', encryptions: 20e6 },
      { kid: 'k4', activated: 200, compromised: null, state: 'deactivated', encryptions: 90e6 },
      { kid: 'k5', activated: 290, compromised: null, state: 'active', encryptions: 75e6 },
    ])
    expect(sim.checks.exposure).toEqual({ kid: 'k3', day: 200, exposedAtCompromise: 20e6, encryptedByKey: 20e6, stillProtected: 20e6 })
  })

  it('compromise with re-wrapping: nothing stays under the compromised key, but it held all data when it leaked', () => {
    const sim = simulateLifecycle({ ...BASE, scenario: 'compromise', rewrap: true })
    // Re-wrapping on days 90 and 180 put days 0-199 (200 million messages) under k3 by day 200.
    expect(sim.checks.exposure).toEqual({ kid: 'k3', day: 200, exposedAtCompromise: 200e6, encryptedByKey: 20e6, stillProtected: 0 })
    expect(sim.keys[2]).toMatchObject({ state: 'destroyed', compromised: 200, destroyed: 201 })
    expect(sim.keys.at(-1).protectedMessages).toBe(365e6)
  })

  it('discards a pre-activated successor when a compromise restarts the schedule', () => {
    // k2 is generated on day 83 for day 90; the compromise on day 85 replaces k1 with k3 instead.
    const sim = simulateLifecycle({ ...BASE, scenario: 'compromise', compromiseDay: 85 })
    expect(sim.keys[1]).toMatchObject({ kid: 'k2', generated: 83, activated: null, destroyed: 85, state: 'destroyed', encryptions: 0 })
    expect(sim.keys[2]).toMatchObject({ kid: 'k3', generated: 85, activated: 85, deactivated: 175 })
  })

  it('nonce budget: SP 800-38D 2³² random-IV limit per key, policy check and the birthday estimate', () => {
    expect(GCM_RANDOM_NONCE_EXPONENT).toBe(32)
    // 100 million messages a day without rotation: 42 days give 4.2·10⁹ ≤ 2³² = 4 294 967 296, day 43 (index 42) passes it.
    const never = simulateLifecycle({ ...BASE, scenario: 'nonce-budget', rotate: 'never', messagesPerDay: 100e6 })
    expect(never.checks.budget).toEqual([{ kid: 'k1', encryptions: 365 * 100e6, day: 42 }])
    expect(never.checks.daysPerBudget).toBeCloseTo(42.94967296, 8)
    // Rotation is time-based in every scenario: 50 million a day for 90 days is 4.5·10⁹ > 2³² (exceeded on day 86 of each key).
    const fifty = simulateLifecycle({ ...BASE, scenario: 'nonce-budget', messagesPerDay: 50e6 })
    expect(fifty.keys.map(key => key.activated)).toEqual([0, 90, 180, 270, 360])
    expect(fifty.checks.policyExceedsBudget).toBe(true)
    expect(fifty.checks.perPeriodMessages).toBe(4.5e9)
    expect(fifty.checks.budget.map(item => [item.kid, item.day])).toEqual([['k1', 85], ['k2', 175], ['k3', 265], ['k4', 355]])
    // 85 days × 50 million = 4.25·10⁹ stays below 2³²; 86 days = 4.3·10⁹ does not.
    expect(simulateLifecycle({ ...BASE, scenario: 'nonce-budget', messagesPerDay: 50e6, cryptoperiodDays: 85 }).checks).toMatchObject({ policyExceedsBudget: false, budget: [] })
    expect(simulateLifecycle({ ...BASE, scenario: 'nonce-budget', messagesPerDay: 50e6, cryptoperiodDays: 86 }).checks.policyExceedsBudget).toBe(true)
    // The policy check fires even when the simulated window ends before the budget is reached.
    const short = simulateLifecycle({ ...BASE, days: 30, messagesPerDay: 50e6 })
    expect(short.checks).toMatchObject({ policyExceedsBudget: true, budget: [] })
    expect(keyUsageDays({ cryptoperiodDays: 90, rotate: 'schedule' })).toBe(90)
    expect(keyUsageDays({ cryptoperiodDays: 90, rotate: 'never' })).toBe(Infinity)
    // A budget smaller than one day of traffic.
    const tiny = simulateLifecycle({ ...BASE, scenario: 'nonce-budget', nonceLimitExponent: 16, days: 3 })
    expect(tiny.checks.budgetBelowOneDay).toBe(true)
    expect(tiny.checks.budget).toEqual([{ kid: 'k1', encryptions: 3e6, day: 0 }])
    // log₂ of q(q − 1)/2⁹⁷ for random 96-bit nonces (values from Python).
    expect(nonceCollisionLog2(90e6)).toBeCloseTo(-44.15315668472225, 9)
    expect(nonceCollisionLog2(2 ** 32)).toBeCloseTo(-33.0000000003359, 9)
    expect(nonceCollisionLog2(1)).toBe(-Infinity)
    expect(nonceCollisionLog2(2 ** 60)).toBe(0)
  })

  it('validates its bounds', () => {
    expect(() => simulateLifecycle({ ...BASE, days: 1096 })).toThrow(/1 to 1095/)
    expect(() => simulateLifecycle({ ...BASE, cryptoperiodDays: 0 })).toThrow(/cryptoperiod/)
    expect(() => simulateLifecycle({ ...BASE, scenario: 'compromise', compromiseDay: 365 })).toThrow(/compromise day/)
    expect(() => simulateLifecycle({ ...BASE, scenario: 'meltdown' })).toThrow(/Unknown scenario/)
    // A daily rotation over the longest window stays bounded.
    const long = simulateLifecycle({ ...BASE, days: 1095, cryptoperiodDays: 1 })
    expect(long.keys).toHaveLength(1095)
  })
})

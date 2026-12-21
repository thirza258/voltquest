/**
 * Deterministic key-lifecycle model for the key-lifecycle tool (course 14). Key versions move through the
 * SP 800-57 Part 1 Rev. 5 §7 states pre-activation, active, deactivated, compromised and destroyed while a
 * constant stream of messages is encrypted, one day at a time. No randomness: the same settings always give
 * the same timeline.
 *
 * What the model leaves out: the suspended state, detection delay (a compromise is discovered the day it
 * happens), key distribution failures, traffic that varies by day, backups and escrow, and the separate
 * recipient-usage period (here the cryptoperiod is the originator-usage period: how long a key may encrypt;
 * deactivated keys keep decrypting the data they protect until it is re-wrapped).
 */

export const KEY_STATES = Object.freeze(['pre-activation', 'active', 'deactivated', 'compromised', 'destroyed'])
export const SCENARIOS = Object.freeze(['routine', 'compromise', 'nonce-budget'])
export const MAX_DAYS = 1095
export const MAX_MESSAGES_PER_DAY = 1e12
/** A successor key is generated and distributed this many days before it becomes active (less for short periods). */
export const LEAD_DAYS = 7
/** SP 800-38D §8.3: at most 2³² invocations with random 96-bit IVs per key. */
export const GCM_RANDOM_NONCE_EXPONENT = 32
export const ALGORITHM = 'AES-256-GCM'

function integerIn(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`)
  return value
}

/**
 * log₂ of the birthday estimate q(q − 1) / 2^(bits + 1) for a repeated random nonce among q messages
 * (capped at 0, i.e. probability 1); −Infinity for fewer than two messages.
 */
export function nonceCollisionLog2(messages, bits = 96) {
  if (messages < 2) return -Infinity
  return Math.min(0, Math.log2(messages) + Math.log2(messages - 1) - (bits + 1))
}

/** Days one key may encrypt: the cryptoperiod with scheduled rotation, the whole simulation without. */
export const keyUsageDays = ({ cryptoperiodDays, rotate }) => (rotate === 'never' ? Infinity : cryptoperiodDays)

/**
 * Runs the model. Options: scenario, days (1–1095), cryptoperiodDays (1–730), messagesPerDay (0–10¹²),
 * nonceLimitExponent (8–64), compromiseDay (0 … days − 1, compromise scenario only), rotate
 * ('schedule' | 'never'), rewrap (boolean). Rotation is time-based: versions start at multiples of the
 * cryptoperiod (restarting at an emergency rotation). The scenario only adds events: 'compromise' compromises
 * the active key on compromiseDay; 'routine' and 'nonce-budget' run the same schedule and differ only in the
 * settings a lesson starts from. Every policy check applies to every scenario.
 *
 * Day d means the whole day: rotations, compromises and key generation happen at its start, then that day's
 * messages are encrypted under the active key. Returns keys (metadata, history segments, counters), the
 * event log and the policy checks the tool turns into findings.
 */
export function simulateLifecycle(options) {
  const scenario = options.scenario ?? 'routine'
  if (!SCENARIOS.includes(scenario)) throw new Error(`Unknown scenario ${scenario}.`)
  const days = integerIn(options.days, 1, MAX_DAYS, 'Simulated days')
  const cryptoperiodDays = integerIn(options.cryptoperiodDays, 1, 730, 'The cryptoperiod')
  const messagesPerDay = integerIn(options.messagesPerDay, 0, MAX_MESSAGES_PER_DAY, 'Messages per day')
  const nonceLimitExponent = integerIn(options.nonceLimitExponent, 8, 64, 'The nonce limit exponent')
  const rotate = options.rotate ?? 'schedule'
  if (!['schedule', 'never'].includes(rotate)) throw new Error('Rotation is "schedule" or "never".')
  const rewrap = Boolean(options.rewrap)
  const compromiseDay = scenario === 'compromise' ? integerIn(options.compromiseDay, 0, days - 1, 'The compromise day') : null
  const budget = 2 ** nonceLimitExponent
  const usageDays = keyUsageDays({ cryptoperiodDays, rotate })
  const lead = Number.isFinite(usageDays) ? Math.min(LEAD_DAYS, usageDays - 1) : 0

  const keys = []
  const events = []
  const pendingDestruction = []
  let active = null
  let pending = null
  let exposure = null

  const log = (day, key, type, detail, from = null, to = null) => events.push({ day, kid: key?.kid ?? null, type, from, to, detail })
  const setState = (key, state, day, detail) => {
    const from = key.state
    key.state = state
    key.history.push({ state, from: day })
    key[{ active: 'activated', deactivated: 'deactivated', compromised: 'compromised', destroyed: 'destroyed' }[state] ?? 'generated'] = day
    log(day, key, state === 'pre-activation' ? 'generated' : state === 'active' ? 'activated' : state, detail, from, state)
  }
  const generate = (day, detail) => {
    const key = { kid: `k${keys.length + 1}`, version: keys.length + 1, algorithm: ALGORITHM, generated: day, activated: null, deactivated: null, compromised: null, destroyed: null, state: null, history: [], encryptions: 0, protectedMessages: 0, scheduledEnd: null, cryptoperiodExceededDay: null, budgetExceededDay: null }
    keys.push(key)
    setState(key, 'pre-activation', day, detail)
    return key
  }
  const activate = (key, day, detail) => {
    setState(key, 'active', day, detail)
    key.scheduledEnd = Number.isFinite(usageDays) ? day + usageDays : null
    active = key
  }
  /** Moves every record still protected by an older key under `target`; emptied keys are destroyed the next day. */
  const rewrapInto = (target, day) => {
    for (const key of keys) {
      if (key === target || key.protectedMessages === 0 || key.state === 'destroyed') continue
      log(day, key, 'rewrapped', `${key.protectedMessages} messages re-encrypted from ${key.kid} to ${target.kid}.`)
      target.protectedMessages += key.protectedMessages
      key.protectedMessages = 0
      pendingDestruction.push({ key, day: day + 1 })
    }
  }

  for (let day = 0; day < days; day++) {
    for (const item of pendingDestruction.filter(entry => entry.day === day)) {
      if (item.key.state !== 'destroyed') setState(item.key, 'destroyed', day, `${item.key.kid} protects no data after the re-wrap and is destroyed.`)
    }

    if (day === 0) {
      activate(generate(0, 'First key version generated.'), 0, 'k1 starts encrypting.')
    }

    if (day === compromiseDay && active) {
      const compromised = active
      exposure = { kid: compromised.kid, day, exposedAtCompromise: compromised.protectedMessages, encryptedByKey: compromised.encryptions }
      setState(compromised, 'compromised', day, `${compromised.kid} is reported compromised and may no longer protect new data.`)
      if (pending) {
        setState(pending, 'destroyed', day, `${pending.kid} was never used; the schedule restarts after the emergency rotation.`)
        pending = null
      }
      const replacement = generate(day, 'Emergency key generated after the compromise.')
      activate(replacement, day, `${replacement.kid} replaces the compromised ${compromised.kid} at once (no distribution lead time).`)
      if (rewrap) rewrapInto(replacement, day)
    } else if (active.scheduledEnd === day) {
      const retiring = active
      const next = pending ?? generate(day, 'Successor generated on its activation day.')
      pending = null
      setState(retiring, 'deactivated', day, `${retiring.kid} stops encrypting; it still decrypts the data it protects.`)
      activate(next, day, `${next.kid} starts encrypting.`)
      if (rewrap) rewrapInto(next, day)
    }

    if (!pending && active.scheduledEnd !== null && active.scheduledEnd - lead === day && lead > 0) {
      pending = generate(day, `Successor generated and distributed ${lead} days before its activation on day ${active.scheduledEnd}.`)
    }

    active.encryptions += messagesPerDay
    active.protectedMessages += messagesPerDay
    const usedDays = day - active.activated + 1
    if (usedDays > cryptoperiodDays && active.cryptoperiodExceededDay === null) {
      active.cryptoperiodExceededDay = day
      log(day, active, 'cryptoperiod-exceeded', `${active.kid} is still encrypting after its ${cryptoperiodDays}-day cryptoperiod.`)
    }
    if (active.encryptions > budget && active.budgetExceededDay === null) {
      active.budgetExceededDay = day
      log(day, active, 'budget-exceeded', `${active.kid} has encrypted more than 2^${nonceLimitExponent} messages with random nonces.`)
    }
  }

  for (const key of keys) {
    key.segments = key.history.map((entry, i) => ({ state: entry.state, from: entry.from, to: key.history[i + 1]?.from ?? days }))
    key.activeDays = key.activated === null ? 0 : (key.deactivated ?? key.compromised ?? days) - key.activated
    key.budgetUsage = key.encryptions / budget
    key.collisionLog2 = nonceCollisionLog2(key.encryptions)
  }
  const total = messagesPerDay * days
  return {
    settings: { scenario, days, cryptoperiodDays, messagesPerDay, nonceLimitExponent, compromiseDay, rotate, rewrap },
    budget,
    usageDays,
    lead,
    keys,
    events,
    totalMessages: total,
    checks: {
      cryptoperiod: keys.filter(key => key.activeDays > cryptoperiodDays).map(key => ({ kid: key.kid, activeDays: key.activeDays, overBy: key.activeDays - cryptoperiodDays, day: key.cryptoperiodExceededDay })),
      budget: keys.filter(key => key.budgetExceededDay !== null).map(key => ({ kid: key.kid, encryptions: key.encryptions, day: key.budgetExceededDay })),
      // The policy itself: one cryptoperiod of traffic per key against the budget (even if the window ends first).
      perPeriodMessages: rotate === 'schedule' ? cryptoperiodDays * messagesPerDay : null,
      policyExceedsBudget: rotate === 'schedule' && cryptoperiodDays * messagesPerDay > budget,
      maxBudgetUsage: Math.max(0, ...keys.map(key => key.budgetUsage)),
      daysPerBudget: messagesPerDay ? budget / messagesPerDay : Infinity,
      budgetBelowOneDay: messagesPerDay > budget,
      exposure: exposure && {
        ...exposure,
        stillProtected: keys.find(key => key.kid === exposure.kid).protectedMessages,
      },
      retainedKeys: keys.filter(key => key.protectedMessages > 0 && key !== active).map(key => key.kid),
    },
  }
}

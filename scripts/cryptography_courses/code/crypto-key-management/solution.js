// Reference solution: a key-lifecycle policy in the spirit of NIST SP 800-57 Part 1 Rev. 5.
//
// key:   { activated: 'YYYY-MM-DD', cryptoperiodDays, retentionDays, compromised, successor }
// today: 'YYYY-MM-DD'. age = whole calendar days (UTC) from activated to today.
//
// 'invalid'      a date is not a real YYYY-MM-DD date, a period is not a whole number of at least 1,
//                retentionDays < cryptoperiodDays, or today is before activated
// 'revoked'      compromised is true (checked right after validation; it beats every rule below)
// 'use'          age < cryptoperiodDays
// 'rotate'       cryptoperiodDays <= age < retentionDays and there is no successor (null or missing)
// 'decrypt-only' cryptoperiodDays <= age < retentionDays and successor names the next key version
// 'destroy'      age >= retentionDays
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86400000

function dayNumber(text) {
  if (typeof text !== 'string') return null
  const match = DATE.exec(text)
  if (!match) return null
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  const ms = Date.UTC(year, month - 1, day)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null
  return ms / DAY_MS
}

function keyAction(key, today) {
  if (!key || typeof key !== 'object') return 'invalid'
  const start = dayNumber(key.activated)
  const now = dayNumber(today)
  const period = key.cryptoperiodDays
  const retention = key.retentionDays
  if (start === null || now === null) return 'invalid'
  if (!Number.isInteger(period) || !Number.isInteger(retention) || period < 1 || retention < period) return 'invalid'
  if (now < start) return 'invalid'
  if (key.compromised === true) return 'revoked'
  const age = now - start
  if (age < period) return 'use'
  if (age < retention) return key.successor ? 'decrypt-only' : 'rotate'
  return 'destroy'
}

// Guided mode: decide what to do with a key today (NIST SP 800-57 Part 1 Rev. 5 key states).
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

// Complete helper: the day number of a real calendar date, or null (it rejects 2026-02-30).
function dayNumber(text) {
  if (typeof text !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  const ms = Date.UTC(year, month - 1, day)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null
  return ms / 86400000
}

function keyAction(key, today) {
  const start = dayNumber(key && key.activated)
  const now = dayNumber(today)
  if (start === null || now === null) return 'invalid'
  // TODO 1: return 'invalid' when cryptoperiodDays or retentionDays is not a whole number of at least 1,
  //         when retentionDays < cryptoperiodDays, or when today is before the activation date.

  // TODO 2: a compromised key is 'revoked', whatever its age.

  const age = now - start
  if (age < key.cryptoperiodDays) return 'use'
  // TODO 3: until retentionDays, return 'rotate' without a successor and 'decrypt-only' with one;
  //         from retentionDays on, return 'destroy'.
  return 'use'
}

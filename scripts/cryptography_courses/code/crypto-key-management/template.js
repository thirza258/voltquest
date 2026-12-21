// Independent mode: return 'use', 'rotate', 'decrypt-only', 'destroy', 'revoked' or 'invalid'.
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
function keyAction(key, today) {
}

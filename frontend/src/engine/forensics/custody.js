/**
 * Append-only chain-of-custody log. Each entry stores the SHA-256 of the entry before it, so removing,
 * reordering or editing an entry in an export is detectable. It shows the log is internally intact; it does not
 * prove who wrote it or when.
 */
import { encode } from './bytes.js'
import { sha256Hex } from './hash.js'

export const CUSTODY_ACTIONS = ['collected', 'received', 'transferred', 'verified', 'copied', 'examined', 'stored', 'returned']
const FIELDS = ['seq', 'time', 'action', 'item', 'from', 'to', 'by', 'purpose', 'sha256', 'prev']
const digest = entry => sha256Hex(encode(JSON.stringify(FIELDS.map(field => entry[field] ?? null))))

/** Returns a new log; `time` is supplied by the caller as ISO text. */
export function appendCustody(log, entry) {
  if (!CUSTODY_ACTIONS.includes(entry.action)) throw new Error(`Unknown custody action ${entry.action}`)
  const missing = ['time', 'item', 'by'].filter(field => !String(entry[field] ?? '').trim())
  if (missing.length) throw new Error(`Custody entries need: ${missing.join(', ')}`)
  const next = { seq: log.length + 1, time: entry.time, action: entry.action, item: entry.item, from: entry.from ?? '', to: entry.to ?? '', by: entry.by, purpose: entry.purpose ?? '', sha256: entry.sha256 ?? '', prev: log.at(-1)?.hash ?? '0'.repeat(64) }
  return [...log, { ...next, hash: digest(next) }]
}

export function verifyCustody(log) {
  let prev = '0'.repeat(64), time = ''
  for (const [index, entry] of log.entries()) {
    if (entry.seq !== index + 1 || entry.prev !== prev || entry.hash !== digest(entry)) return { ok: false, brokenAt: index + 1, reason: 'This entry does not match the chain before it' }
    if (entry.time < time) return { ok: false, brokenAt: index + 1, reason: 'This entry is dated before the previous one' }
    prev = entry.hash; time = entry.time
  }
  return { ok: true, entries: log.length }
}

/** Gaps in possession: an item handed to one person and next handled by another without a transfer. */
export function custodyGaps(log, item) {
  const gaps = []
  let holder = null
  for (const entry of log.filter(row => row.item === item)) {
    if (holder && entry.from && entry.from !== holder) gaps.push({ seq: entry.seq, expected: holder, found: entry.from })
    if (['collected', 'received', 'transferred', 'returned'].includes(entry.action)) holder = entry.to || entry.by
  }
  return gaps
}

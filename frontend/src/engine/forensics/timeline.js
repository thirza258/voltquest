/** Case timeline: one event shape for every source, normalized to UTC, with exports and simple correlation. */
import { inZone, toUtc } from './time.js'

/**
 * Applies the learner's clock setting for the evidence item. Events whose zone is unknown stay in the list with
 * `ms: null`, so they are visible but never sorted as if they were UTC.
 */
export function normalizeEvent(event, clock) {
  const utc = toUtc(event.stamp, clock)
  return { ref: event.ref, kind: event.kind, text: event.text, source: event.source, raw: event.stamp?.raw ?? '', stored: event.stamp?.iso ?? '', storedZone: event.stamp?.zone ?? 'utc', ms: utc?.ms ?? null, iso: utc?.iso ?? null, adjusted: utc?.adjusted ?? false }
}
export const sortEvents = events => [...events].sort((a, b) => (a.ms === null) - (b.ms === null) || a.ms - b.ms || a.ref.localeCompare(b.ref, 'en', { numeric: true }))

export function filterEvents(events, { from = null, to = null, query = '', sources = null, kinds = null } = {}) {
  const text = query.trim().toLowerCase()
  return events.filter(event => (from === null || (event.ms !== null && event.ms >= from)) && (to === null || (event.ms !== null && event.ms <= to))
    && (!text || `${event.text} ${event.kind} ${event.ref}`.toLowerCase().includes(text)) && (!sources || sources.includes(event.source)) && (!kinds || kinds.includes(event.kind)))
}
/** Events within `seconds` of a moment, nearest first: temporal proximity suggests a link, it does not prove one. */
export const eventsNear = (events, ms, seconds) => events.filter(event => event.ms !== null && Math.abs(event.ms - ms) <= seconds * 1000).sort((a, b) => Math.abs(a.ms - ms) - Math.abs(b.ms - ms))

/** Buckets for the activity histogram. */
export function histogram(events, buckets = 48) {
  const timed = events.filter(event => event.ms !== null)
  if (!timed.length) return { from: 0, to: 0, width: 0, counts: [] }
  const from = Math.min(...timed.map(event => event.ms)), to = Math.max(...timed.map(event => event.ms))
  const width = Math.max(1000, Math.ceil((to - from + 1) / buckets))
  const counts = new Array(Math.ceil((to - from + 1) / width)).fill(0)
  for (const event of timed) counts[Math.floor((event.ms - from) / width)]++
  return { from, to, width, counts }
}

const csvCell = value => /[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value)
export function timelineCsv(events, offsetMinutes = 0) {
  return ['utc,local,source,kind,reference,description,stored value', ...events.map(event => [event.iso ?? 'zone unknown', event.ms === null ? '' : inZone(event.ms, offsetMinutes), event.source, event.kind, event.ref, event.text, event.raw].map(csvCell).join(','))].join('\n')
}
/** Sleuth Kit body file (TSK 3.x): seconds since 1970 for atime, mtime, ctime and crtime. */
export function bodyfile(entries) {
  const seconds = stamp => stamp && stamp.zone === 'utc' ? Math.floor(stamp.ms / 1000) : 0
  return entries.map(entry => ['0', `${entry.path}${entry.deleted ? ' (deleted)' : ''}`, entry.id ?? 0, entry.dir ? 'd/d---------' : 'r/r---------', entry.uid ?? 0, entry.gid ?? 0, entry.size ?? 0, seconds(entry.times?.accessed), seconds(entry.times?.modified), seconds(entry.times?.changed), seconds(entry.times?.created)].join('|')).join('\n')
}

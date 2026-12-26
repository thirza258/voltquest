/**
 * Record views: turns the content of one file into rows with references, and into timeline events. Every format adds a
 * reader here, so the table, the filter, the bookmarks and the timeline work the same way for all of them.
 *
 * reader(bytes, { ref, name, year }) => { title, columns, rows: [{ id, cells, stamp, kind, text }], info, warnings }
 */
import { text } from './bytes.js'
import { identify } from './signatures.js'
import { parseLog } from './logs.js'
import { recordRef } from './refs.js'
import { openContainer, resolve, entryRef } from './vfs.js'
import { plugin } from './formats/index.js'
import { normalizeEvent, sortEvents } from './timeline.js'

export const LOG_TITLES = { syslog: 'System log', 'iso-syslog': 'System log', access: 'Web server access log', container: 'Container log', flow: 'Network flow log', app: 'Application log', jsonl: 'JSON Lines log', json: 'JSON records', csv: 'CSV table', text: 'Text' }
const summary = fields => fields.message ?? fields.description ?? fields.eventName ?? Object.entries(fields).filter(([key]) => !/time|date/i.test(key)).slice(0, 5).map(([key, value]) => `${key}=${value}`).join(' ')

function logReader(bytes, { name, year }) {
  const log = parseLog(text(bytes), { name, year })
  return {
    title: log.rows[0]?.fields.log && log.rows[0].summary ? log.rows[0].fields.log : LOG_TITLES[log.format], info: { format: log.format }, columns: log.columns, warnings: log.warnings,
    rows: log.rows.map(row => ({ id: `L${row.line}`, line: row.line, cells: row.fields, stamp: row.stamp, kind: row.kind ?? row.fields.event ?? row.fields.action ?? row.fields.level ?? log.format, text: row.summary ? row.summary : log.format === 'access' ? `${row.fields.ip} ${row.fields.method} ${row.fields.path} ${row.fields.status}` : summary(row.fields), raw: row.text })),
  }
}

export const READERS = { text: logReader, json: logReader, jsonl: logReader, csv: logReader }
export const readerFor = type => Object.hasOwn(READERS, type) ? READERS[type] : plugin('readers', type)

export function records(vfs, ref, options = {}) {
  const target = resolve(vfs, ref), bytes = target.bytes()
  // A partition of a firmware dump is known by the hint of its container, not by a signature; a caller may pass 'data' for it.
  const type = [options.type, target.type].find(name => name && readerFor(name)) ?? identify(bytes, target.name).type
  const reader = readerFor(type)
  if (!reader) return null
  const view = reader(bytes, { ref: target.ref, name: target.name, vfs, ...options })
  return { ref: target.ref, type, ...view, rows: view.rows.map(row => ({ ...row, ref: recordRef(target.ref, row.id) })) }
}

const DOCUMENTS = new Set(['docx', 'xlsx', 'apk'])
const MACB = [['created', 'File created'], ['modified', 'Content modified'], ['accessed', 'Accessed'], ['changed', 'Metadata changed'], ['deleted', 'Deleted']]
/** Timeline events of one reference: filesystem times for containers, records for everything else. */
export function eventsOf(vfs, ref, options = {}) {
  // A document is a ZIP container only technically: its parts carry no useful times. Formats with their own records
  // (messages, container images) describe events better than the parts they contain.
  const target = resolve(vfs, ref), { type } = identify(target.bytes(), target.name)
  const container = DOCUMENTS.has(type) || readerFor(type) ? null : openContainer(vfs, ref)
  if (container) {
    return container.entries.flatMap(entry => MACB.flatMap(([key, label]) => entry.times?.[key] ? [{ ref: entryRef(container, entry), kind: label, source: container.label, stamp: entry.times[key], text: `${entry.path}${entry.deleted ? ' (deleted)' : ''}` }] : []))
  }
  const view = records(vfs, ref, options)
  // A row can hold several times (sent, received, read). `events` lists the ones after the first.
  return view ? view.rows.flatMap(row => [row, ...(row.events ?? [])].flatMap(item => item.stamp ? [{ ref: row.ref, kind: item.kind, source: view.title, stamp: item.stamp, text: item.text }] : [])) : []
}

/** Normalized, sorted events of several references. `clocks` maps an evidence id to its clock setting. */
export function collectTimeline(vfs, refs, clocks = {}) {
  const events = [], skipped = []
  for (const ref of refs) {
    const evidence = ref.slice(0, 6)
    try { for (const event of eventsOf(vfs, ref, { year: clocks[evidence]?.year ?? null })) events.push(normalizeEvent(event, clocks[evidence])) } catch (error) { skipped.push({ ref, reason: error.message }) }
  }
  return { events: sortEvents(events), skipped }
}

/**
 * Text log parsing: traditional and ISO syslog, application logs, web access logs, CSV and JSON Lines. Every
 * row keeps its line number, raw text and the timestamp exactly as written.
 */
import { auditFields, auditText } from './audit.js'
import { fromClf, fromIso, fromSyslog, fromUnix, fromUnixMs, fromUnixNs, fromUnixUs } from './time.js'
import { LIMITS } from './limits.js'

const SYSLOG = /^([A-Z][a-z]{2}\s+\d{1,2} \d{2}:\d{2}:\d{2}) (\S+) ([^:[]+)(?:\[(\d+)\])?: ?(.*)$/
const ISO_SYSLOG = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})) (\S+) ([A-Za-z_(][^:[\s]*)(?:\[(\d+)\])?: ?(.*)$/
const ACCESS = /^(\S+) (\S+) (\S+) \[([^\]]+)\] "([A-Z]+) (\S+) ([^"]+)" (\d{3}) (\d+|-)(?: "([^"]*)" "([^"]*)")?/
/** Container runtimes under Kubernetes: time, stream, F(ull) or P(artial) line, message. */
const CRI = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})) (stdout|stderr) ([FP]) ?(.*)$/
const APP = /^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:\s?(?:Z|UTC|[+-]\d{2}:?\d{2}))?)\]?\s+(.*)$/

/** Field names that hold the event time in common JSON and CSV logs, in order of preference. */
const TIME_KEYS = ['eventTime', 'requestReceivedTimestamp', 'lastTimestamp', 'firstTimestamp', 'eventTimestamp', 'timeNano', '@timestamp', 'timestamp', 'time', 'ts', 'datetime', 'createdDateTime', 'recorded_at', 'date', 'modified', 'mtime', 'start']

export function parseCsv(source) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { field += '"'; i++ } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

/** Nested JSON as dotted keys; arrays of scalars are joined, other arrays are indexed. */
export function flatten(value, prefix = '', out = {}, depth = 0) {
  if (value !== null && typeof value === 'object' && depth < 8) {
    if (Array.isArray(value) && value.every(item => item === null || typeof item !== 'object')) out[prefix] = value.join(', ')
    else for (const [key, item] of Object.entries(value)) flatten(item, prefix ? `${prefix}.${key}` : key, out, depth + 1)
  } else out[prefix] = value === null ? '' : String(value)
  return out
}
function valueTime(value) {
  if (value === undefined || value === '') return null
  const iso = fromIso(value)
  if (iso) return iso
  if (/^\d{10}(\.\d+)?$/.test(value)) return fromUnix(Number(value))
  if (/^\d{13}$/.test(value)) return fromUnixMs(Number(value))
  if (/^\d{16}$/.test(value)) return fromUnixUs(value)
  if (/^\d{19}$/.test(value)) return fromUnixNs(value)
  return null
}
function timeFrom(fields) {
  if (fields.__REALTIME_TIMESTAMP) return { key: '__REALTIME_TIMESTAMP', stamp: fromUnixUs(fields.__REALTIME_TIMESTAMP) }
  for (const key of TIME_KEYS) if (fields[key] !== undefined) { const stamp = valueTime(fields[key]); if (stamp) return { key, stamp } }
  return { key: null, stamp: null }
}
const keyValues = message => Object.fromEntries([...message.matchAll(/(?:^|[\s;,])([A-Za-z_][\w.-]*)=("[^"]*"|[^\s;,]+)/g)].map(([, key, value]) => [key, value.replace(/^"|"$/g, '')]))

/** Facts from sshd, sudo, su, useradd and systemd messages, so filters can use names instead of phrases. */
export function authFields(program, message) {
  let match
  if ((match = /^(Accepted|Failed) (\S+) for (invalid user )?(\S+) from (\S+) port (\d+)/.exec(message))) return { event: match[1] === 'Accepted' ? 'login-accepted' : 'login-failed', method: match[2], user: match[4], ip: match[5], port: match[6], ...(match[3] ? { invalidUser: 'yes' } : {}) }
  if ((match = /^Invalid user (\S*) from (\S+)/.exec(message))) return { event: 'invalid-user', user: match[1], ip: match[2] }
  if ((match = /session (opened|closed) for user ([\w.-]+)/.exec(message))) return { event: `session-${match[1]}`, user: match[2] }
  if ((match = /^Disconnected from (?:user (\S+) )?(\S+) port/.exec(message))) return { event: 'disconnected', ...(match[1] ? { user: match[1] } : {}), ip: match[2] }
  if (program === 'sudo' && (match = /^\s*(\S+) : (?:(.*?) ; )?TTY=(\S+) ; PWD=(.*?) ; USER=(\S+) ; COMMAND=(.*)$/.exec(message))) return { event: match[2] ? 'sudo-denied' : 'sudo', user: match[1], runAs: match[5], command: match[6], cwd: match[4] }
  if ((match = /^new user: name=([^,]+)/.exec(message))) return { event: 'user-created', user: match[1], ...keyValues(message) }
  if ((match = /^(Started|Stopped|Starting|Stopping|Created slice|Reloading) (.*?)\.?$/.exec(message))) return { event: match[1].toLowerCase().replace(' ', '-'), unit: match[2] }
  return keyValues(message)
}

/**
 * `{ format, rows, columns, warnings }`. Rows: `{ line, stamp, fields, text }`. `year` fills in traditional syslog
 * dates; without it those rows have no stamp and a warning says why.
 */
export function parseLog(source, { year = null, name = '' } = {}) {
  const warnings = []
  const clean = source.replace(/^\uFEFF/, '')
  if (/\.csv$/i.test(name)) {
    const table = parseCsv(clean), header = table[0] ?? []
    const rows = table.slice(1, LIMITS.rows + 1).map((cells, index) => {
      const fields = Object.fromEntries(header.map((key, i) => [key, cells[i] ?? '']))
      return { line: index + 2, stamp: timeFrom(fields).stamp, fields, text: cells.join(',') }
    })
    if (table.length - 1 > rows.length) warnings.push(`Only the first ${LIMITS.rows} rows are listed`)
    return { format: 'csv', columns: header, rows, warnings }
  }
  const trimmed = clean.trimStart()
  let lines = clean.split(/\r?\n/)
  const first = tryJson(lines.find(line => line.trim()) ?? ''), single = first && lines.filter(line => line.trim()).length === 1
  if (trimmed.startsWith('[') || (trimmed.startsWith('{') && (!first || (single && wrapsRecords(first))))) {
    const document = tryJson(trimmed)
    if (document) {
      const list = Array.isArray(document) ? document : Object.values(document).find(value => Array.isArray(value) && value.length && typeof value[0] === 'object') ?? [document]
      return jsonRows(list.map((value, index) => ({ line: index + 1, value, text: JSON.stringify(value) })), 'json', warnings)
    }
  }
  if (lines.at(-1) === '') lines.pop()
  if (lines.length > LIMITS.rows) { warnings.push(`Only the first ${LIMITS.rows} lines are listed`); lines = lines.slice(0, LIMITS.rows) }
  if (tryJson(lines[0] ?? '')) return jsonRows(lines.flatMap((text, index) => { const value = tryJson(text); return value ? [{ line: index + 1, value, text }] : [] }), 'jsonl', warnings)

  if (/^version account-id /.test(lines[0] ?? '')) return flowRows(lines, warnings)

  const counts = { syslog: 0, 'iso-syslog': 0, access: 0, container: 0, app: 0, text: 0 }
  const rows = lines.map((text, index) => {
    const row = { line: index + 1, stamp: null, fields: {}, text }
    let match
    if ((match = SYSLOG.exec(text))) {
      counts.syslog++
      row.stamp = year ? fromSyslog(match[1], year) : null
      row.fields = { time: match[1], host: match[2], program: match[3], pid: match[4] ?? '', message: match[5], ...authFields(match[3], match[5]) }
    } else if ((match = ISO_SYSLOG.exec(text))) {
      counts['iso-syslog']++
      row.stamp = fromIso(match[1]); row.fields = { time: match[1], host: match[2], program: match[3], pid: match[4] ?? '', message: match[5], ...authFields(match[3], match[5]) }
    } else if ((match = ACCESS.exec(text))) {
      counts.access++
      row.stamp = fromClf(match[4])
      row.fields = { time: match[4], ip: match[1], user: match[3] === '-' ? '' : match[3], method: match[5], path: match[6], protocol: match[7], status: match[8], bytes: match[9] === '-' ? '0' : match[9], referrer: match[10] ?? '', agent: match[11] ?? '' }
    } else if ((match = CRI.exec(text))) {
      counts.container++
      const inner = tryJson(match[4])
      row.stamp = fromIso(match[1]); row.fields = { time: match[1], stream: match[2], message: match[4], ...(inner && !Array.isArray(inner) ? flatten(inner) : keyValues(match[4])), ...(match[3] === 'P' ? { partial: 'yes' } : {}) }
    } else if ((match = APP.exec(text))) {
      counts.app++
      const rest = /^(?:\[?(TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERROR|CRITICAL|FATAL|AUDIT)\]?\s+)?(.*)$/.exec(match[2])
      row.stamp = fromIso(match[1]); row.fields = { time: match[1], level: rest[1] ?? '', message: rest[2], ...keyValues(rest[2]) }
    } else { counts.text++; row.fields = { message: text } }
    return row
  })
  const format = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'text'
  if (counts.syslog && !year) warnings.push('This syslog format has no year. Set the year in the clock settings to place these lines on a timeline.')
  return { format, columns: columnsOf(rows), rows, warnings }
}
/** One JSON object on one line can be a record, or an envelope such as CloudTrail's {"Records": [...]}. */
const wrapsRecords = value => !Array.isArray(value) && !auditFields(value) && !timeFrom(flatten(value)).stamp && Object.values(value).some(item => Array.isArray(item) && item.length && item[0] !== null && typeof item[0] === 'object')
function tryJson(text) { if (!/^\s*[[{]/.test(text)) return null; try { return JSON.parse(text) } catch { return null } }
function jsonRows(items, format, warnings) {
  if (items.length > LIMITS.rows) { warnings.push(`Only the first ${LIMITS.rows} records are listed`); items = items.slice(0, LIMITS.rows) }
  const rows = items.map(({ line, value, text }) => { const audit = auditFields(value), fields = { ...audit, ...flatten(value) }; return { line, stamp: timeFrom(fields).stamp, fields, text, ...(audit ? { summary: auditText(audit), kind: audit.action } : {}) } })
  return { format, columns: columnsOf(rows), rows, warnings }
}
/** VPC flow log files name their columns in the first line. */
function flowRows(lines, warnings) {
  const header = lines[0].trim().split(/\s+/), PROTOCOLS = { 1: 'icmp', 6: 'tcp', 17: 'udp' }
  const rows = lines.slice(1).filter(line => line.trim()).map((text, index) => {
    const values = text.trim().split(/\s+/), fields = Object.fromEntries(header.map((name, i) => [name, values[i] ?? '']))
    return { line: index + 2, stamp: /^\d+$/.test(fields.start ?? '') ? fromUnix(Number(fields.start)) : null, fields, text, kind: fields.action, summary: `${fields.srcaddr}:${fields.srcport} to ${fields.dstaddr}:${fields.dstport} ${PROTOCOLS[fields.protocol] ?? fields.protocol} ${fields.bytes} bytes ${fields.action}` }
  })
  return { format: 'flow', columns: header, rows, warnings }
}
function columnsOf(rows) {
  const seen = new Map()
  for (const row of rows) for (const key of Object.keys(row.fields)) seen.set(key, (seen.get(key) ?? 0) + 1)
  return [...seen.keys()]
}

/**
 * Filter terms separated by spaces. `field:value` and `field=value` test one field, `-term` excludes, quotes keep
 * spaces, and a plain term searches the whole line. All terms must match.
 */
export function compileFilter(query) {
  const terms = [...String(query ?? '').matchAll(/(-)?(?:([\w@.-]+)(!=|>=|<=|[:=<>]))?("[^"]*"|\S+)/g)].map(([whole, not, field, operator, value]) => ({ plain: whole.slice(not ? 1 : 0).replace(/"/g, '').toLowerCase(), not: Boolean(not), field: field?.toLowerCase(), operator, value: value.replace(/^"|"$/g, '').toLowerCase() }))
  return row => terms.every(({ plain, not, field, operator, value }) => {
    let hit
    if (field) {
      const keys = Object.keys(row.fields).filter(key => { const name = key.toLowerCase(); return name === field || name.endsWith(`.${field}`) || name.endsWith(`/${field}`) })
      // A time (11:40) or an image name (web:5.4) looks like field:value. Without such a field it is plain text.
      hit = !keys.length && (operator === ':' || operator === '=') ? row.text.toLowerCase().includes(plain) : keys.some(key => {
        const actual = String(row.fields[key]).toLowerCase()
        if (operator === '=') return actual === value
        if (operator === '!=') return actual !== value
        if (operator === ':') return actual.includes(value)
        const a = Number(actual), b = Number(value)
        return operator === '>' ? a > b : operator === '<' ? a < b : operator === '>=' ? a >= b : a <= b
      })
    } else hit = row.text.toLowerCase().includes(value)
    return not ? !hit : hit
  })
}

/** Counts per value of one field, most frequent first. */
export function countBy(rows, field) {
  const counts = new Map()
  for (const row of rows) { const value = row.fields[field]; if (value !== undefined && value !== '') counts.set(value, (counts.get(value) ?? 0) + 1) }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value), 'en', { numeric: true }))
}

/**
 * Threshold rule: `count` rows that match `query` within `windowSeconds`, grouped by `groupBy`, optionally followed
 * by a row matching `then` with the same group value. Returns the rows that satisfied it. A match is a lead.
 */
export function correlate(rows, { query, groupBy, count = 1, windowSeconds = 300, then = null }) {
  const first = compileFilter(query), second = then ? compileFilter(then) : null
  const timed = rows.filter(row => Number.isFinite(row.ms)).sort((a, b) => a.ms - b.ms || a.line - b.line)
  const groups = new Map()
  for (const row of timed) if (first(row)) { const key = groupBy ? row.fields[groupBy] ?? '' : ''; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row) }
  const alerts = []
  for (const [key, list] of groups) {
    for (let start = 0; start + count <= list.length;) {
      const end = start + count - 1
      if (list[end].ms - list[start].ms > windowSeconds * 1000) { start++; continue }
      let last = end
      while (last + 1 < list.length && list[last + 1].ms - list[start].ms <= windowSeconds * 1000) last++
      const followed = second ? timed.find(row => row.ms >= list[end].ms && row.ms - list[last].ms <= windowSeconds * 1000 && second(row) && (!groupBy || (row.fields[groupBy] ?? '') === key)) : null
      if (!second || followed) alerts.push({ group: key, count: last - start + 1, from: list[start], to: list[last], followed })
      start = last + 1
    }
  }
  return alerts.sort((a, b) => a.from.ms - b.from.ms)
}

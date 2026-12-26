/**
 * What is known about application databases beyond the file format: which columns of published schemas hold times and in
 * which unit, and how a row reads as a sentence. A schema is recognised by table and column names, never by file name, and
 * a table that is not listed here still gets its times through `guessUnit` and a plain summary.
 *
 * Schemas follow Chromium (history and cookie databases), Firefox places, Android telephony, contacts and call log
 * providers, iOS sms.db and the Manifest.db of iTunes/Finder backups. Applications change their schemas between versions,
 * so every entry works with the columns it finds.
 */
import { FormatError } from '../bytes.js'
import { fromUnix } from '../time.js'
import { jsonOf, readPlist } from './apps-plist.js'
import { guessUnit, stampOf, unitLabel } from './apps-time.js'

/** Values come from the evidence, so only the listed names count, never what an object inherits. */
const named = (names, value) => Object.hasOwn(names, value ?? '') ? names[value] : null
const list = (names, value) => named(names, value) ?? `value ${value}`
const CORE = ['link', 'typed address', 'bookmark', 'subframe loaded by the page', 'subframe opened by the user', 'suggestion', 'start page', 'form', 'reload', 'keyword search', 'keyword']
const QUALIFIERS = [[0x01000000, 'back or forward'], [0x02000000, 'address bar'], [0x04000000, 'home page'], [0x08000000, 'other application'], [0x40000000, 'redirect by the page'], [0x80000000, 'redirect by the server']]
/** Chromium page transition: a core type in the low byte and flags above it. */
export function transitionText(value) {
  if (typeof value !== 'number') return ''
  const flags = value >>> 0
  return [list(CORE, flags & 255), ...QUALIFIERS.filter(([bit]) => (flags & bit) >>> 0 === bit).map(([, label]) => label)].join(', ')
}
const DOWNLOAD = { 0: 'in progress', 1: 'complete', 2: 'cancelled', 4: 'interrupted' }
const FIREFOX_VISIT = [null, 'link', 'typed address', 'bookmark', 'embedded content', 'permanent redirect', 'temporary redirect', 'download', 'framed link', 'reload']
const SMS = { 1: 'inbox', 2: 'sent', 3: 'draft', 4: 'outbox', 5: 'failed', 6: 'queued' }
const CALL = { 1: 'Incoming call', 2: 'Outgoing call', 3: 'Missed call', 4: 'Voicemail', 5: 'Rejected call', 6: 'Blocked call' }
const flag = value => value === 1 || value === '1'
/** iOS up to version 10 stored seconds, later versions nanoseconds. */
const appleUnit = value => Math.abs(Number(value)) > 1e12 ? 'mac-ns' : 'mac-s'
const page = row => row ? `${row.title ? `"${row.title}" ` : ''}${row.url}` : 'a page that is no longer in the table'

/** Metadata of a backed-up file: an archived `MBFile` object with Unix seconds. Null when it cannot be read. */
export function readBackupFile(bytes) {
  if (!(bytes instanceof Uint8Array)) return null
  try { const { root, archiver } = readPlist(bytes); return archiver && root.type === 'dict' ? jsonOf(root) : null } catch (error) { if (error instanceof FormatError) return null; throw error }
}

/**
 * `needs`: columns that identify the table. `times`: `[column, unit, event]` in order of importance, where the unit can
 * depend on the value and the event on the row. `text(row, db)` gets the cells and lookups into the other tables.
 */
const KNOWN = [
  { app: 'Chromium history', table: 'urls', needs: ['url', 'title', 'last_visit_time'], times: [['last_visit_time', 'webkit', 'Last visit of a page']], text: row => `${page(row)}, ${row.visit_count ?? '?'} visits, ${row.typed_count ?? 0} typed` },
  { app: 'Chromium history', table: 'visits', needs: ['url', 'visit_time', 'transition'], times: [['visit_time', 'webkit', 'Page visit']], text: (row, db) => `Visited ${page(db.row('urls', row.url))} (${transitionText(row.transition)}${row.from_visit ? `, from visit ${row.from_visit}` : ''})` },
  {
    app: 'Chromium history', table: 'downloads', needs: ['target_path', 'start_time', 'state'], times: [['start_time', 'webkit', 'Download started'], ['end_time', 'webkit', 'Download finished'], ['last_access_time', 'webkit', 'Downloaded file opened in the browser']],
    text: (row, db) => { const chain = db.where('downloads_url_chains', 'id', row.id), from = chain.sort((a, b) => a.chain_index - b.chain_index).at(-1)?.url ?? row.tab_url; return `Download of ${row.target_path || row.current_path}${from ? ` from ${from}` : ''}: ${list(DOWNLOAD, row.state)}, ${row.received_bytes ?? '?'} of ${row.total_bytes ?? '?'} bytes` },
  },
  { app: 'Chromium history', table: 'downloads_url_chains', needs: ['chain_index', 'url'], times: [], text: row => `Download ${row.id}, address ${row.chain_index}: ${row.url}` },
  { app: 'Chromium history', table: 'keyword_search_terms', needs: ['url_id', 'term'], times: [], text: (row, db) => `Searched for "${row.term}" (${page(db.row('urls', row.url_id))})` },
  { app: 'Chromium cookies', table: 'cookies', needs: ['host_key', 'name', 'creation_utc'], times: [['creation_utc', 'webkit', 'Cookie created'], ['last_access_utc', 'webkit', 'Cookie last used'], ['last_update_utc', 'webkit', 'Cookie updated'], ['expires_utc', 'webkit', null]], text: row => `Cookie ${row.name} for ${row.host_key}${row.path ?? ''}${!row.value && row.encrypted_value ? ', value encrypted' : ''}` },
  { app: 'Firefox history', table: 'moz_places', needs: ['url', 'rev_host', 'last_visit_date'], times: [['last_visit_date', 'unix-us', 'Last visit of a page']], text: row => `${page(row)}, ${row.visit_count ?? '?'} visits` },
  { app: 'Firefox history', table: 'moz_historyvisits', needs: ['place_id', 'visit_date', 'visit_type'], times: [['visit_date', 'unix-us', 'Page visit']], text: (row, db) => `Visited ${page(db.row('moz_places', row.place_id))} (${list(FIREFOX_VISIT, row.visit_type)}${row.from_visit ? `, from visit ${row.from_visit}` : ''})` },
  {
    app: 'Android messages', table: 'sms', needs: ['address', 'date', 'type', 'body'], times: [['date', 'unix-ms', row => row.type === 1 ? 'SMS received' : row.type === 2 ? 'SMS sent' : 'SMS stored'], ['date_sent', 'unix-ms', 'SMS sent by the other side']],
    text: row => `${row.type === 1 ? 'From' : 'To'} ${row.address}: ${row.body ?? ''} (${list(SMS, row.type)})`,
  },
  { app: 'Android messages', table: 'threads', needs: ['snippet', 'recipient_ids', 'date'], times: [['date', 'unix-ms', 'Conversation updated']], text: (row, db) => `Conversation with ${String(row.recipient_ids ?? '').split(' ').map(id => db.row('canonical_addresses', id)?.address ?? `recipient ${id}`).join(', ')}, ${row.message_count ?? '?'} messages, last: ${row.snippet ?? ''}` },
  { app: 'Android contacts', table: 'raw_contacts', needs: ['display_name', 'account_id'], times: [], text: row => `Contact ${row.display_name}${flag(row.deleted) ? ' (marked as deleted)' : ''}` },
  { app: 'Android contacts', table: 'data', needs: ['raw_contact_id', 'mimetype_id', 'data1'], times: [], text: (row, db) => `${db.row('raw_contacts', row.raw_contact_id)?.display_name ?? `Contact ${row.raw_contact_id}`}: ${row.data1 ?? ''} (${String(db.row('mimetypes', row.mimetype_id)?.mimetype ?? 'unknown field').split('/').pop()})` },
  { app: 'Android contacts', table: 'calls', needs: ['number', 'date', 'duration', 'type'], times: [['date', 'unix-ms', row => named(CALL, row.type) ?? 'Call']], text: row => `${named(CALL, row.type) ?? 'Call'} ${row.name ? `${row.name} ` : ''}${row.number}, ${row.duration} s` },
  {
    app: 'iOS messages', table: 'message', needs: ['text', 'handle_id', 'date', 'is_from_me'],
    times: [['date', appleUnit, row => flag(row.is_from_me) ? 'Message sent' : 'Message received'], ['date_delivered', appleUnit, 'Message delivered'], ['date_read', appleUnit, 'Message read'], ['date_edited', appleUnit, 'Message edited'], ['date_retracted', appleUnit, 'Message unsent']],
    text: (row, db) => `${flag(row.is_from_me) ? 'To' : 'From'} ${db.row('handle', row.handle_id)?.id ?? 'unknown address'}: ${row.text ?? (row.attributedBody ? 'text is only in attributedBody, which is not decoded' : 'no text')}`,
  },
  { app: 'iOS messages', table: 'chat_recoverable_message_join', needs: ['message_id', 'delete_date'], times: [['delete_date', appleUnit, 'Message moved to Recently Deleted']], text: row => `Message ${row.message_id} is in Recently Deleted` },
  { app: 'iOS messages', table: 'chat_message_join', needs: ['chat_id', 'message_id'], times: [['message_date', appleUnit, null]], text: (row, db) => `Message ${row.message_id} belongs to chat ${db.row('chat', row.chat_id)?.chat_identifier ?? row.chat_id}` },
  { app: 'iOS messages', table: 'handle', needs: ['id', 'service'], times: [], text: row => `Address ${row.id} (${row.service})` },
  {
    app: 'iOS backup index', table: 'Files', needs: ['fileID', 'domain', 'relativePath', 'flags'], times: [], text: row => `${row.domain}/${row.relativePath}`,
    // The times sit inside the archived object of the `file` column.
    events: (row, raw) => { const file = readBackupFile(raw('file')); return file ? [['LastModified', 'File modified'], ['Birth', 'File created'], ['LastStatusChange', 'File metadata changed']].flatMap(([key, kind]) => { const stamp = Number.isInteger(file[key]) ? fromUnix(file[key]) : null; return stamp ? [{ kind, stamp: { ...stamp, source: `file.${key}: ${stamp.source}` } }] : [] }) : [] },
  },
]

const has = (table, name) => table.columns?.some(column => column.name.toLowerCase() === name.toLowerCase()) ?? false
const knownFor = table => KNOWN.find(item => item.table.toLowerCase() === table.name.toLowerCase() && item.needs.every(name => has(table, name))) ?? null
/** The application a schema belongs to, or null. */
export function applicationOf(tables) { for (const table of tables) { const known = knownFor(table); if (known) return known.app } return null }

// -- tables without a published schema ----------------------------------------------------------------------------------
const BODY = /^(?:body|text|message|content|msg|message_text)$/i, SENDER = /^(?:sender|sender_name|sender_id|from|from_user|from_id|author|address|handle)$/i
const EVENTS = [[/^(?:sent|date_sent|time_sent|sent_time|send_time)/i, 'Message sent'], [/^(?:received|date_received|receive_time|delivered)/i, 'Message received'], [/^(?:read|date_read|seen)/i, 'Message read'], [/^edited/i, 'Message edited'], [/^deleted/i, 'Message deleted']]
const short = value => { const text = String(value ?? ''); return text.length > 300 ? `${text.slice(0, 300)}…` : text }
function plainText(row, body, sender) {
  if (body) return `${sender ? `${row[sender]}: ` : ''}${short(row[body])}${Object.entries(row).some(([name, value]) => /^(?:is_)?deleted$/i.test(name) && flag(value)) ? ' (marked as deleted)' : ''}`
  return Object.entries(row).filter(([, value]) => value !== null).slice(0, 5).map(([name, value]) => `${name}=${short(value)}`).join(' ')
}

/**
 * How to read one table: `units` maps time columns to a unit id, `describe(cells, db, raw)` gives the events and the
 * sentence of a row. `sample(column)` returns values for the unit guess. `choice` overrides units by column ('' for none).
 */
export function profileOf(table, sample, choice = {}) {
  const known = knownFor(table), columns = table.columns ?? [], times = [], units = {}
  const add = (column, unit, event, basis) => {
    times.push([column, unit, event])
    units[column] = { unit: typeof unit === 'function' ? unit(sample(column).find(value => value) ?? 0) : unit, basis }
  }
  for (const [name, unit, event] of known?.times ?? []) { const column = columns.find(item => item.name.toLowerCase() === name.toLowerCase()); if (column && choice[column.name] === undefined) add(column.name, unit, event, 'schema') }
  const body = known ? null : columns.find(column => BODY.test(column.name))?.name, sender = body && columns.find(column => SENDER.test(column.name))?.name
  for (const column of columns) {
    if (units[column.name] || (column.alias && choice[column.name] === undefined)) continue
    const picked = choice[column.name], unit = picked === undefined ? guessUnit(column.name, sample(column.name)) : picked
    if (unit) add(column.name, unit, (body && EVENTS.find(([pattern]) => pattern.test(column.name))?.[1]) || `${table.name}.${column.name}`, picked === undefined ? 'values' : 'chosen')
  }
  const stampFor = (cells, column, unit) => stampOf(cells[column], typeof unit === 'function' ? unit(cells[column]) : unit, column)
  return {
    app: known?.app ?? null, units,
    describe(cells, db, raw = () => null) {
      const events = times.flatMap(([column, unit, event]) => { const stamp = stampFor(cells, column, unit); return stamp ? [{ column, stamp, basis: units[column].basis, kind: typeof event === 'function' ? event(cells) : event }] : [] })
      const more = known?.events?.(cells, raw) ?? []
      const text = short(known ? known.text(cells, db) : plainText(cells, body, sender))
      // A time without an event name is real but says nothing about an action, for example when a cookie expires.
      return { text, times: events, events: [...events.filter(item => item.kind), ...more].map(({ stamp, kind }) => ({ stamp, kind, text })) }
    },
  }
}
/** `visits.visit_time: WebKit microseconds since 1601 (known schema)` for every time column, as the reader reports it. */
export const unitNotes = (table, profile) => Object.entries(profile.units).map(([column, { unit, basis }]) => `${table.name}.${column}: ${unitLabel(unit)} (${{ schema: 'known schema', values: 'assumed from name and values', chosen: 'chosen' }[basis]})`)

/** Lookups across tables. `load(table)` returns the cells of its rows by key; indexes are built when first used. */
export function lookups(load) {
  const tables = new Map(), columns = new Map()
  const rows = name => { if (!tables.has(name)) tables.set(name, load(name) ?? new Map()); return tables.get(name) }
  return {
    row: (name, key) => rows(name).get(String(key)),
    where(name, column, value) {
      const id = `${name}\u0001${column}`
      if (!columns.has(id)) {
        const index = new Map()
        for (const cells of rows(name).values()) { const key = String(cells[column]); if (index.has(key)) index.get(key).push(cells); else index.set(key, [cells]) }
        columns.set(id, index)
      }
      return [...(columns.get(id).get(String(value)) ?? [])]
    },
  }
}

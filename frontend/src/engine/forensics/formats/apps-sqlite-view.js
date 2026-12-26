/**
 * SQLite databases as the workbench shows them: rows of every table with references, units and sentences, one table page by
 * page, recovered rows, the contents of a log, and the bytes of a single row.
 *
 * Record ids: `table/rowid` for a row (`table/key,key` in a WITHOUT ROWID table); the same with `@wal` for a row whose state
 * with the write-ahead log differs from the main file, and with `@journal` for one that a rollback journal would restore;
 * `recovered/...` for a carved row (apps-sqlite-recover.js). A recovered row never appears among live rows.
 */
import { FormatError, hex } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { compileFilter } from '../logs.js'
import { containerOf, formatRef, parseRef, recordRef, sameRef } from '../refs.js'
import { toUtc } from '../time.js'
import { entryRef, openContainer, resolve } from '../vfs.js'
import { ENCODINGS, PAGE_KINDS, btreePage, cellsOf, countRows, eachRow, idPart, mapPages, openDatabase, plain, readFreelist, readSchema, rowId, rowKey, serialClass, serialSize, tablesOf, varint, versionText } from './apps-sqlite.js'
import { applyLog, compareStates, isJournal, isWal, looksLikeLogName, parseLog, rowIndex } from './apps-sqlite-logs.js'
import { applicationOf, lookups, profileOf, unitNotes } from './apps-sqlite-known.js'
import { CAVEAT, recoverRows } from './apps-sqlite-recover.js'
import { unitLabel } from './apps-time.js'

const SAMPLE_ROWS = 200, COMMITS_COMPARED = 40, CHANGES = 2000
const INTERNAL = /^sqlite_/i, LOG_STATE = /@(wal|journal)$/
const WAL_NOTE = 'This database is set to write-ahead logging. These rows come from the main file only: a -wal file beside it can hold newer versions and rows that are not here yet.'

/** One state of a database with everything a view needs; tables are read when first asked for. */
function describeState(db, problems, choices = {}) {
  const schema = readSchema(db, problems), tables = new Map(tablesOf(schema).map(table => [table.name, table])), samples = new Map(), profiles = new Map(), extra = new Map()
  const sampleOf = name => {
    if (!samples.has(name)) { const rows = []; eachRow(db, tables.get(name), row => { rows.push(row); return rows.length < SAMPLE_ROWS }, { problems: [] }); samples.set(name, rows) }
    return samples.get(name)
  }
  const load = name => { const table = tables.get(name), rows = new Map(); if (table) eachRow(db, table, row => { rows.set(rowKey(table, row), cellsOf(row)); return rows.size < LIMITS.records }, { problems: [] }); return rows }
  const find = lookups(load)
  const profile = table => {
    if (!profiles.has(table.name)) {
      const values = column => { const index = table.columns.findIndex(item => item.name === column); return [...(tables.has(table.name) ? sampleOf(table.name).map(row => row.values[index]) : []), ...(extra.get(table.name)?.map(cells => cells[column]) ?? [])] }
      profiles.set(table.name, table.columns ? profileOf(table, values, choices[table.name] ?? {}) : { units: {}, app: null, describe: () => ({ text: '', times: [], events: [] }) })
    }
    return profiles.get(table.name)
  }
  return {
    db, schema, tables, profile, addSamples: (name, cells) => { extra.set(name, cells) },
    describe: (table, cells, raw) => profile(table).describe(cells, find, raw),
    describeRow: (table, row, cells) => profile(table).describe(cells, find, name => row.values[row.columns.findIndex(column => column.name === name)]),
  }
}

/** Cells for the shared record table, where every value is text and NULL stays visible as a word. */
const textCells = (name, rowid, cells, more = {}) => ({ table: name, rowid: rowid === null ? '' : String(rowid), ...more, ...Object.fromEntries(Object.entries(cells).map(([key, value]) => [Object.hasOwn(more, key) || key === 'table' || key === 'rowid' ? `${key} (column)` : key, value === null ? 'NULL' : String(value)])) })
/**
 * Column names of rows from different tables. The table shows only the first few, so what every row has comes first and the
 * rest follows by how many rows fill it.
 */
function columnsOf(rows, first) {
  const filled = new Map()
  for (const row of rows) for (const [name, value] of Object.entries(row.cells)) filled.set(name, (filled.get(name) ?? 0) + (value !== 'NULL' && value !== ''))
  return [...first, ...[...filled].filter(([name]) => !first.includes(name)).sort((a, b) => b[1] - a[1]).map(([name]) => name)]
}
const FIRST = ['table', 'rowid', 'summary']
const journalMode = header => header.writeVersion === 2 && header.readVersion === 2 ? 'write-ahead log' : 'rollback journal'
const headerInfo = (db, app) => ({ ...(app ? { 'Recognised as': app } : {}), 'Page size': db.pageSize, Pages: db.count, Encoding: ENCODINGS[db.encoding], Journal: journalMode(db.header), 'Free pages': db.header.freelistCount, 'Written by SQLite': versionText(db.header.libraryVersion) })

// -- log files that belong to a database ---------------------------------------------------------------------------------
/** Log files the learner can choose: in the same folder, among the evidence items, or taken out of evidence earlier. */
export function logFiles(vfs, ref) {
  const target = resolve(vfs, ref), parsed = parseRef(ref), found = []
  const kindOf = read => { try { const bytes = read(); return isWal(bytes) ? 'wal' : isJournal(bytes) ? 'journal' : null } catch { return null } }
  const add = (item, name, place, ready, read) => {
    const exact = looksLikeLogName(name, target.name), kind = exact ?? /-(wal|journal)$/i.exec(name)?.[1].toLowerCase() ?? (ready ? kindOf(read) : null)
    if (kind && !sameRef(item, target.ref)) found.push({ ref: item, name, kind, place, ready, exact: Boolean(exact) })
  }
  if (parsed.steps.length) {
    const container = openContainer(vfs, formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) })), folder = parsed.steps.at(-1).replace(/[^/]*$/, '')
    for (const entry of container.entries) if (!entry.dir && entry.path.startsWith(folder) && !entry.path.slice(folder.length).includes('/') && /-(?:wal|journal)$/i.test(entry.path)) add(entryRef(container, entry), entry.name, 'same folder', true, () => entry.read())
  }
  for (const id of vfs.store.ids()) { const item = vfs.store.item(id), ready = vfs.store.hasCopy(id); add(id, item.name, 'evidence item', ready, () => vfs.store.bytes(id)) }
  for (const item of vfs.store.derived()) add(item.id, item.name, 'extracted file', true, () => vfs.store.bytes(item.id))
  return found.sort((a, b) => b.exact - a.exact)
}
const database = (state, ref) => { const target = resolve(state.vfs, ref); return { target, main: openDatabase(target.bytes()) } }
function logFor(state, ref, main) {
  if (!ref) return null
  const target = resolve(state.vfs, ref)
  return { target, log: parseLog(target.bytes(), main.pageSize, target.name) }
}
/**
 * The log that SQLite itself would use: the file with the fitting name in the same folder, or the only one among the evidence
 * items. A log that cannot be read must not hide the database, so the view says so and goes on with the main file.
 */
function siblingLog(vfs, ref, main, warnings) {
  if (!vfs || !ref) return null
  const fitting = logFiles(vfs, ref).filter(item => item.exact && item.ready), file = parseRef(ref).steps.length ? fitting.find(item => item.place === 'same folder') : fitting[0]
  if (!file) return null
  if (file.place !== 'same folder' && fitting.length > 1) { warnings.push('Several log files fit by name. Choose the right one in the Tables tab'); return null }
  try {
    const log = parseLog(resolve(vfs, file.ref).bytes(), main.pageSize, file.name)
    return { file, log, db: applyLog(main, log) }
  } catch (error) {
    if (!(error instanceof FormatError)) throw error
    warnings.push(`The log file ${file.name} was left out: ${error.message}`)
    return null
  }
}

// -- all rows of all tables ------------------------------------------------------------------------------------------------
/**
 * Rows of every table for the record view and the timeline. When the caller passes `vfs` and a write-ahead log with the
 * fitting name is in reach, rows that differ with the log are added with `@wal`, as SQLite itself would apply that file.
 */
export function databaseView(bytes, { ref = null, vfs = null } = {}) {
  const main = openDatabase(bytes), problems = [], state = describeState(main, problems), rows = [], warnings = [...main.warnings], notes = []
  const names = [...state.tables.values()].filter(table => table.name !== 'sqlite_schema'), app = applicationOf(names)
  const beside = siblingLog(vfs, ref, main, warnings), sibling = beside?.log.kind === 'wal' ? beside : null
  if (beside && !sibling && beside.log.hot) warnings.push(`The rollback journal ${beside.file.name} is active: SQLite would undo the last transaction when it opens this database. These rows show the main file as it was found; the Tables tab shows both states`)
  let full = false
  const push = (from, table, row, suffix, more) => {
    if (rows.length >= LIMITS.records) { full = true; return false }
    const cells = cellsOf(row), { text, events } = from.describeRow(table, row, cells), [first, ...others] = events
    rows.push({ id: `${rowId(table, row)}${suffix}`, cells: textCells(table.name, row.rowid, cells, { summary: text, ...more }), stamp: first?.stamp ?? null, kind: first?.kind ?? `Row of ${table.name}`, text, events: others })
    return true
  }
  let changed = new Map(), after = null
  if (sibling) {
    const { changes } = compareStates(main, sibling.db, { problems, limit: LIMITS.records })
    changed = new Map(changes.map(item => [item.id, item.change]))
    if (changes.length) { after = describeState(sibling.db, problems); warnings.push(`${changes.length} rows differ with the write-ahead log ${sibling.file.name}. The state with the log carries @wal in its reference`) }
  }
  for (const table of names) {
    if (table.problem) { warnings.push(`Table ${table.name} could not be read: ${table.problem}`); continue }
    eachRow(main, table, row => push(state, table, row, '', sibling ? { state: { deleted: 'main file, deleted in the log', changed: 'main file, changed in the log' }[changed.get(rowId(table, row))] ?? 'main file' } : {}), { problems })
    notes.push(...unitNotes(table, state.profile(table)))
  }
  const inMain = rows.length
  if (after) for (const table of after.tables.values()) if (table.name !== 'sqlite_schema' && table.columns) eachRow(after.db, table, row => { const change = changed.get(rowId(table, row)); return change ? push(after, table, row, '@wal', { state: `log: ${change}` }) : true }, { problems })
  if (full) warnings.push(`Only the first ${LIMITS.records} rows are listed; the Tables tab reads every table completely`)
  if (journalMode(main.header) === 'write-ahead log' && !sibling) warnings.push(WAL_NOTE)
  if (problems.length) warnings.push(...new Set(problems))
  return { title: app ?? 'SQLite database', info: { ...headerInfo(main, app), Tables: names.length, Rows: inMain, ...(sibling ? { 'Write-ahead log': `${sibling.file.name}, ${changed.size} rows differ` } : {}), 'Time columns': notes.join('; ') || 'none recognised' }, columns: columnsOf(rows, sibling ? [...FIRST, 'state'] : FIRST), rows, warnings }
}

// -- operations ------------------------------------------------------------------------------------------------------------
const inUtc = (stamp, clock) => { const utc = toUtc(stamp, clock ?? {}); return { ms: utc?.ms ?? null, iso: utc?.iso ?? null, stored: stamp.iso, raw: stamp.raw, source: stamp.source, unit: stamp.unit, zone: stamp.zone } }
const eventsFor = (described, clock) => described.events.map(({ stamp, kind, text }) => ({ kind, text, ...inUtc(stamp, clock) }))
const timesFor = (described, clock) => Object.fromEntries(described.times.map(({ column, stamp, basis }) => [column, { ...inUtc(stamp, clock), basis }]))

export function schemaOp(state, { ref, wal = null }) {
  const { target, main } = database(state, ref), problems = [], chosen = logFor(state, wal, main), db = chosen ? applyLog(main, chosen.log) : main
  const view = describeState(db, problems), { header } = db, map = mapPages(db, view.schema, problems), usage = {}
  for (let page = 1; page <= db.count; page++) { const use = map.get(page)?.use ?? 'not referenced'; usage[use] = (usage[use] ?? 0) + 1 }
  const tables = [...view.tables.values()].map(table => {
    const profile = view.profile(table), { rows, pages } = countRows(db, table, problems)
    return {
      name: table.name, root: table.root, rows, pages, internal: INTERNAL.test(table.name), withoutRowid: Boolean(table.withoutRowid), strict: Boolean(table.strict), sql: table.sql, problem: table.problem ?? null,
      columns: (table.columns ?? []).map(({ name, type, primaryKey, notNull, generated, alias }) => ({ name, type, primaryKey, notNull, generated, rowid: alias, unit: profile.units[name]?.unit ?? null, unitLabel: unitLabel(profile.units[name]?.unit), unitBasis: profile.units[name]?.basis ?? null })),
    }
  })
  const others = type => view.schema.filter(item => item.type === type).map(({ name, table, root, sql }) => ({ name, table, root, sql }))
  const free = readFreelist(db, []), warnings = [...main.warnings, ...new Set(problems), ...(chosen?.log.warnings ?? [])]
  return {
    ref: target.ref, name: target.name, application: applicationOf([...view.tables.values()]), pageSize: db.pageSize, reserved: header.reserved, pages: db.count, encoding: ENCODINGS[db.encoding], journalMode: journalMode(header), freelist: { pages: header.freelistCount, trunks: free.trunks.length, leaves: free.leaves.length },
    autoVacuum: header.largestRoot ? header.incrementalVacuum ? 'incremental' : 'full' : 'none', userVersion: header.userVersion, applicationId: header.applicationId, schemaCookie: header.schemaCookie, changeCounter: header.changeCounter, library: versionText(header.libraryVersion), usage,
    tables, indexes: others('index'), views: others('view'), triggers: others('trigger'), virtualTables: others('virtual'), logs: logFiles(state.vfs, ref),
    log: chosen ? logSummary(chosen) : null, warnings,
  }
}
const logSummary = ({ target, log }) => ({ ref: target.ref, name: target.name, kind: log.kind, pageSize: log.pageSize, frames: log.frames.length, commits: log.commits?.length ?? null, committed: log.kind === 'wal' ? log.frames.filter(frame => frame.state === 'committed').length : null, hot: log.hot ?? null, salts: log.salt?.map(value => hex(Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value))) ?? null, sequence: log.sequence ?? null, byteOrder: log.byteOrder ?? null })
const tableOf = (view, name) => { const table = view.tables.get(name); if (!table) throw new FormatError(`This state of the database has no table ${name}`); if (!table.columns) throw new FormatError(`Table ${name} cannot be read: ${table.problem}`); return table }

/** Whether the state with the log is the newer one. A rollback journal holds the older pages instead. */
const logIsNewer = log => log.kind === 'wal'
/**
 * Splits a record id into its plain form and the state it belongs to. A row of a state with a log cannot be shown without
 * that log: silently falling back to the main file would show another version of the row under the same reference.
 */
function stateOf(record, main, chosen) {
  const kind = LOG_STATE.exec(record)?.[1] ?? null
  if (kind && chosen?.log.kind !== kind) throw new FormatError(`This reference belongs to the state with the ${kind === 'wal' ? 'write-ahead log' : 'rollback journal'}: choose that file`)
  return { id: record.replace(LOG_STATE, ''), db: kind ? applyLog(main, chosen.log) : main }
}
/** One table page by page. `state: 'wal'` reads the database with the log applied, and rows say how the states differ. */
export function rowsOp(state, { ref, table: name, wal = null, state: which = wal ? 'wal' : 'main', query = '', offset = 0, limit = 100, units = {}, clock = null }) {
  const { target, main } = database(state, ref), problems = [], chosen = logFor(state, wal, main), after = chosen ? applyLog(main, chosen.log) : null
  if (which === 'wal' && !after) throw new FormatError('Choose a log file to see the state with the log')
  const db = which === 'wal' ? after : main, view = describeState(db, problems, { [name]: units }), table = tableOf(view, name), test = query.trim() ? compileFilter(query) : null
  let other = null
  // A row that only one state has was added or deleted, depending on which state is the newer one.
  const alone = chosen && (which === 'wal') === logIsNewer(chosen.log) ? 'added' : 'deleted'
  if (after) { const from = which === 'wal' ? main : after; other = rowIndex(from, readSchema(from, []), { problems: [], only: item => item.name === name, limit: LIMITS.records * 5 }).tables.get(name)?.rows ?? new Map() }
  const rows = [], size = Math.min(Math.max(1, limit), LIMITS.rows)
  let total = 0, matched = 0
  eachRow(db, table, row => {
    total++
    let cells = null
    if (test) { cells = cellsOf(row); const shown = textCells(name, row.rowid, cells); if (!test({ fields: { ...shown, ...cells }, text: Object.values(shown).join(' ') })) return true }
    if (matched++ < offset || rows.length >= size) return true
    const key = rowKey(table, row), twin = other?.get(key), change = !other ? null : !twin ? alone : hex(twin.cell.payload.bytes) === hex(row.cell.payload.bytes) ? null : 'changed'
    const id = `${rowId(table, row)}${which === 'wal' && change ? `@${chosen.log.kind}` : ''}`, origin = db.origin(row.page)
    cells ??= cellsOf(row)
    const described = view.describeRow(table, row, cells)
    rows.push({ id, ref: recordRef(target.ref, id), rowid: row.rowid === null ? null : String(row.rowid), cells, change, text: described.text, times: timesFor(described, clock), events: eventsFor(described, clock), page: row.page, cell: row.at, from: origin.from, frame: origin.frame ?? null })
    return true
  }, { problems })
  const profile = view.profile(table)
  return {
    ref: target.ref, table: name, state: which, total, matched, rows, warnings: [...new Set(problems)],
    columns: table.columns.filter(column => column.generated !== 'virtual').map(column => ({ name: column.name, type: column.type, primaryKey: column.primaryKey, rowid: column.alias, unit: profile.units[column.name]?.unit ?? null, unitLabel: unitLabel(profile.units[column.name]?.unit), unitBasis: profile.units[column.name]?.basis ?? null })),
  }
}
/** Position of a row in its table, or of a carved row in the list of recovered rows, so a view can open the right page. */
export function locateOp(state, { ref, record, wal = null }) {
  const { main } = database(state, ref), chosen = logFor(state, wal, main), wanted = parseRef(record)?.record ?? ''
  if (wanted.startsWith('recovered/')) {
    const index = recoverRows(main, chosen?.log ?? null).rows.findIndex(row => row.id === wanted || row.also.includes(wanted))
    return { table: null, index }
  }
  const { id, db } = stateOf(wanted, main, chosen)
  const table = tablesOf(readSchema(db, [])).find(item => id.startsWith(`${idPart(item.name)}/`))
  let at = 0, index = -1
  if (table?.columns) eachRow(db, table, row => { if (rowId(table, row) === id) { index = at; return false } at++; return true }, { problems: [] })
  return { table: table?.name ?? null, index }
}

const SOURCES = { page: 'the page belongs to this table', layout: 'the columns fit this table', several: 'the columns fit several tables', none: 'no table fits' }
function recovered(main, log, problems, clock) {
  const result = recoverRows(main, log), view = describeState(log ? applyLog(main, log) : main, problems), byTable = new Map()
  // An emptied table has no live values left to recognise a time by, so the recovered ones serve as the sample.
  for (const row of result.rows) if (row.layout) byTable.set(row.table, [...(byTable.get(row.table) ?? []), row.cells].slice(0, SAMPLE_ROWS))
  for (const [name, cells] of byTable) view.addSamples(name, cells)
  const rows = result.rows.map(({ layout, values: _values, types: _types, key: _key, ...row }) => {
    const described = layout ? view.describe(layout.table, row.cells) : { text: Object.values(row.cells).map(String).join(' '), times: [], events: [] }, missing = [...(row.rowid === null && layout?.hasRowid ? [layout.columns.find(column => column.alias)?.name ?? 'rowid'] : []), ...row.lost]
    const text = `${row.remains !== null ? `${row.remains} ` : ''}${described.text}`.trim()
    return { ...row, basisText: SOURCES[row.basis], missing, text, times: timesFor(described, clock), events: eventsFor(described, clock).map(event => ({ ...event, kind: `Recovered: ${event.kind}` })), stamps: described.events }
  })
  return { ...result, rows }
}
/** Carved rows. They are candidates, listed apart from the tables, each with its place in the file and what is missing. */
export function recoverOp(state, { ref, wal = null, query = '', table = null, offset = 0, limit = 100, clock = null }) {
  const { target, main } = database(state, ref), chosen = logFor(state, wal, main), problems = [], result = recovered(main, chosen?.log ?? null, problems, clock)
  const test = compileFilter(query), tables = {}
  for (const row of result.rows) tables[row.table ?? 'unknown'] = (tables[row.table ?? 'unknown'] ?? 0) + 1
  const matched = result.rows.filter(row => (!table || (row.table ?? 'unknown') === table) && test({ fields: { ...row.cells, table: row.table ?? 'unknown', completeness: row.completeness, source: row.source }, text: `${row.text} ${Object.values(row.cells).join(' ')}` }))
  const rows = matched.slice(offset, offset + Math.min(limit, LIMITS.rows)).map(({ stamps: _stamps, ...row }) => ({ ...row, ref: recordRef(target.ref, row.id), also: row.also.map(id => recordRef(target.ref, id)), current: row.current && recordRef(target.ref, row.current), file: row.from === 'main' ? target.ref : chosen.target.ref }))
  return { ref: target.ref, caveat: CAVEAT, total: result.total, matched: matched.length, tables, rows, copies: result.copies, space: result.space, warnings: [...result.warnings, ...new Set(problems)] }
}
/** Carved rows of the database and of the log beside it in the shared record form (type `sqlite-recovered`), for proofs. */
export function recoveredView(bytes, { ref = null, vfs = null } = {}) {
  const main = openDatabase(bytes), problems = [], beside = siblingLog(vfs, ref, main, problems), result = recovered(main, beside?.log ?? null, problems, null)
  const rows = result.rows.map(row => ({ id: row.id, cells: textCells(row.table ?? 'unknown', row.rowid, row.cells, { summary: row.text, completeness: row.completeness, source: row.source, missing: row.missing.join(', ') }), stamp: row.stamps[0]?.stamp ?? null, kind: `Recovered: ${row.stamps[0]?.kind ?? `row of ${row.table ?? 'an unknown table'}`}`, text: row.text, events: [] }))
  return { title: 'Recovered SQLite rows', info: { Candidates: result.total, 'Copies of existing rows left out': result.copies, ...(beside ? { 'Log file': beside.file.name } : {}) }, columns: columnsOf(rows, [...FIRST, 'completeness', 'source', 'missing']), rows, warnings: [CAVEAT, ...result.warnings, ...new Set(problems)] }
}

const FRAME_STATES = { committed: 'committed', uncommitted: 'valid, but no commit follows', stale: 'left from before the log was restarted', damaged: 'checksum does not fit' }
const pageUse = (map, page) => { const use = map?.get(page); return use ? { use: use.use, owner: use.owner?.name ?? null } : { use: null, owner: null } }
function frameRow(frame, use, walRef) {
  return { id: `frame/${frame.index}`, ref: walRef && recordRef(walRef, `frame/${frame.index}`), frame: frame.index, page: frame.page, ...use, commit: frame.commit || null, transaction: frame.commitNumber ?? null, salt: frame.salt?.map(value => hex(Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value))).join(' ') ?? null, checksum: frame.checksum, state: frame.state ?? null, stateText: FRAME_STATES[frame.state] ?? null, current: frame.current ?? null, offset: frame.offset }
}
/**
 * A log against its database: every frame, the transactions, and the rows that differ. For a write-ahead log `before` is the
 * main file and `after` the state with the log; for a rollback journal `before` is the state the journal would restore.
 */
export function walOp(state, { ref, wal, offset = 0, limit = 200 }) {
  if (!wal) throw new FormatError('Choose the log file that belongs to this database')
  const { target, main } = database(state, ref), chosen = logFor(state, wal, main), { log } = chosen, problems = [], applied = applyLog(main, log), [older, newer] = logIsNewer(log) ? [main, applied] : [applied, main]
  const view = describeState(newer, problems), past = describeState(older, []), map = mapPages(newer, view.schema, []), before = mapPages(older, past.schema, [])
  const describe = change => {
    const source = change.after ? view : past, table = source.tables.get(change.table), cells = change.after ?? change.before
    // The reference names the state in which the row can be opened: the log for the newer rows of a write-ahead log and for
    // the rows that only a journal still has, the main file for all others.
    const inLog = logIsNewer(log) ? change.after !== null : change.after === null
    return { ...change, ref: recordRef(target.ref, `${change.id}${inLog ? `@${log.kind}` : ''}`), text: table?.columns ? source.describe(table, cells).text : '' }
  }
  const { changes, truncated } = compareStates(older, newer, { problems, limit: CHANGES }), warnings = [...log.warnings], transactions = []
  if (truncated) warnings.push(`Only the first ${CHANGES} changed rows are listed`)
  if (log.kind === 'wal') {
    let last = main
    for (const commit of log.commits.slice(0, COMMITS_COMPARED)) {
      const step = applyLog(main, log, commit.number), result = compareStates(last, step, { problems: [], limit: CHANGES })
      transactions.push({ ...commit, frames: log.frames.filter(frame => frame.commitNumber === commit.number).map(frame => frame.index), changes: result.changes })
      last = step
    }
    if (log.commits.length > COMMITS_COMPARED) warnings.push(`Rows were compared for the first ${COMMITS_COMPARED} of ${log.commits.length} transactions`)
    if (log.frames.length && !log.commits.length) warnings.push('The log holds no complete transaction, so SQLite would ignore it')
    const ignored = log.frames.filter(frame => frame.state !== 'committed').length
    if (ignored) warnings.push(`${ignored} frames are not part of the current state. SQLite ignores them, but the Recovered rows tab reads them`)
  }
  return {
    ref: target.ref, log: logSummary(chosen), total: log.frames.length, transactions, warnings: [...warnings, ...new Set(problems)],
    frames: log.frames.slice(offset, offset + Math.min(limit, LIMITS.rows)).map(frame => { const now = pageUse(map, frame.page); return frameRow(frame, now.use ? now : pageUse(before, frame.page), chosen.target.ref) }),
    changes: changes.map(describe), counts: { added: changes.filter(item => item.change === 'added').length, changed: changes.filter(item => item.change === 'changed').length, deleted: changes.filter(item => item.change === 'deleted').length },
  }
}
/** Records of a log on its own (types `sqlite-wal` and `sqlite-journal`). Without the database the pages have no table names. */
export function logView(bytes) {
  const log = parseLog(bytes, null), journal = log.kind === 'journal'
  const rows = log.frames.map(frame => {
    let kind = null
    try { const page = btreePage(frame.data, frame.page, log.pageSize); kind = page && `${PAGE_KINDS[page.type]} page with ${page.cells.length} cells` } catch (error) { if (!(error instanceof FormatError)) throw error }
    const { id, frame: number, page, commit, salt, checksum, stateText } = frameRow(frame, {}, null)
    const cells = { frame: String(number), page: String(page), content: kind ?? 'not a b-tree page', ...(journal ? {} : { commit: commit ? `yes, ${commit} pages` : 'no', salt }), checksum: checksum === null ? 'cannot be checked' : checksum ? 'valid' : 'does not fit', ...(journal ? {} : { state: stateText }) }
    return { id, cells, stamp: null, kind: 'Log frame', text: journal ? `Page ${page} as it was before the last transaction` : `Frame ${number}: page ${page}, ${stateText}${commit ? ', ends a transaction' : ''}` }
  })
  return {
    title: journal ? 'SQLite rollback journal' : 'SQLite write-ahead log', columns: Object.keys(rows[0]?.cells ?? {}), rows,
    info: { 'Page size': log.pageSize, ...(journal ? { 'Page images': log.frames.length, 'Pages before the transaction': log.initialPages } : { 'Checkpoint sequence': log.sequence, Frames: log.frames.length, Transactions: log.commits.length }) },
    warnings: ['A log is read together with its database: open the database and choose this file in the Tables tab to see rows', ...log.warnings],
  }
}

// -- the bytes of one row ----------------------------------------------------------------------------------------------------
/** Where payload bytes lie: a long record continues on overflow pages, so a value can have several places. */
function places(db, parts, from, length) {
  const out = []
  let start = 0
  for (const part of parts) { const a = Math.max(from, start), b = Math.min(from + length, start + part.length); if (a < b) out.push({ page: part.page, offset: db.origin(part.page).offset + part.offset + a - start, length: b - a }); start += part.length }
  return out
}
/** File, page and byte range of a row, with the meaning of every part of the cell. */
export function hexOp(state, { ref, id, wal = null }) {
  const record = String(id ?? parseRef(ref)?.record ?? ''), { target, main } = database(state, containerOf(ref)), chosen = logFor(state, wal, main)
  const fileOf = from => from === 'main' ? target.ref : chosen.target.ref
  if (record.startsWith('recovered/')) {
    const row = recoverRows(main, chosen?.log ?? null).rows.find(item => item.id === record || item.also.includes(record))
    if (!row) throw new FormatError(`${record} was not found in this database${chosen ? '' : '; it may need the log file'}`)
    return { id: row.id, ref: fileOf(row.from), offset: row.fileOffset, length: row.length, page: row.page, cell: row.offset, frame: row.frame, live: false, parts: [] }
  }
  const { id: plainId, db } = stateOf(record, main, chosen), table = tablesOf(readSchema(db, [])).find(item => plainId.startsWith(`${idPart(item.name)}/`))
  let row = null
  if (table?.columns) eachRow(db, table, item => { if (rowId(table, item) !== plainId) return true; row = item; return false }, { problems: [] })
  if (!row) throw new FormatError(`${record} does not exist in this state of the database`)
  const { cell } = row, origin = db.origin(row.page), base = origin.offset, { bytes, parts } = cell.payload, out = []
  const at = cell.at + (cell.child === null ? 0 : 4), [, afterSize] = varint(db.page(row.page), at)
  if (cell.child !== null) out.push({ name: 'child page', offset: base + cell.at, length: 4, value: cell.child })
  out.push({ name: 'payload length', offset: base + at, length: afterSize - at, value: cell.size })
  if (row.rowid !== null) out.push({ name: 'rowid', offset: base + afterSize, length: cell.body - afterSize, value: plain(row.rowid) })
  let [headerSize, cursor] = varint(bytes, 0)
  const push = (name, from, length, value, extra = {}) => { const [first, ...rest] = places(db, parts, from, length); if (first) out.push({ name, offset: first.offset, length: first.length, value, ...extra, ...(rest.length ? { continues: rest } : {}) }) }
  push('header length', 0, cursor, headerSize)
  const stored = slot => row.columns.find(column => column.slot === slot)?.name ?? `column ${slot + 1}`
  row.record.types.forEach((type, slot) => { const [, next] = varint(bytes, cursor); push(`type of ${stored(slot)}`, cursor, next - cursor, type, { meaning: `${serialClass(type)}${serialSize(type) ? `, ${serialSize(type)} bytes` : ''}` }); cursor = next })
  row.record.types.forEach((type, slot) => { if (serialSize(type)) push(stored(slot), row.record.offsets[slot], serialSize(type), plain(row.record.values[slot], serialClass(type))) })
  return { id: record, ref: fileOf(origin.from), offset: base + cell.at, length: cell.length, page: row.page, cell: cell.at, frame: origin.frame ?? null, live: true, parts: out }
}

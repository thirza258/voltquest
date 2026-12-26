import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { concat, encode, hex, text } from '../bytes.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { sha256Hex } from '../hash.js'
import { eventsOf, records } from '../records.js'
import { formatRef, parseRef } from '../refs.js'
import { createVfs, list, resolve } from '../vfs.js'
import apps from './apps.js'
import { backupFileId } from './apps-backup.js'
import { jsonOf, plistView, readPlist } from './apps-plist.js'
import { databaseView, logFiles } from './apps-sqlite-view.js'
import { eachRow, openDatabase, readSchema, serialClass, tablesOf } from './apps-sqlite.js'
import { applyLog, parseLog, parseWal } from './apps-sqlite-logs.js'
import { CAVEAT, recoverRows } from './apps-sqlite-recover.js'
import { parseTable } from './apps-sqlite-sql.js'
import { transitionText } from './apps-sqlite-known.js'
import { guessUnit, stampOf } from './apps-time.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/apps/', import.meta.url)
const cache = new Map()
/** A golden sample. Databases are stored compressed. The bytes are shared, so tests that change them take a copy. */
function sample(name) {
  if (!cache.has(name)) { const plain = new URL(name, dir); cache.set(name, new Uint8Array(existsSync(plain) ? readFileSync(plain) : gunzipSync(readFileSync(new URL(`${name}.gz`, dir))))) }
  return cache.get(name)
}
const golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8'))
/** A state with working copies of the given samples as EV-001, EV-002 and so on. */
function open(...items) {
  const store = new EvidenceStore('test')
  items.forEach((item, index) => { const [name, bytes] = Array.isArray(item) ? item : [item, sample(item)], id = `EV-00${index + 1}`; store.load({ id, name, size: bytes.length, sha256: sha256Hex(bytes) }, bytes); store.makeCopy(id) })
  return { ...createState(), store, vfs: createVfs(store) }
}
/** Runs an operation and proves that its result can cross the worker boundary and holds no BigInt, which JSON refuses. */
function run(state, op, args) { const out = dispatch(state, op, args); JSON.stringify(out); return structuredClone(out) }

// -- the same exact form of values that the cross-check script writes ---------------------------------------------------
const digest = value => createHash('sha256').update(typeof value === 'string' || value instanceof Uint8Array ? value : JSON.stringify(value)).digest('hex')
function canon(value, type) {
  if (type === 'null') return null
  if (type === 'integer') return ['i', String(value)]
  if (type === 'real') { const bytes = Buffer.alloc(8); bytes.writeDoubleBE(value); return ['r', bytes.toString('hex')] }
  if (type === 'blob') return value.length < 60 ? ['b', hex(value)] : ['b', value.length, digest(value)]
  return [...value].length < 60 ? ['t', value] : ['t', Buffer.byteLength(value), digest(value)]
}
function dump(db) {
  const out = {}, problems = []
  for (const table of tablesOf(readSchema(db, problems))) {
    if (table.name === 'sqlite_schema') continue
    const kept = table.columns.map((column, index) => ({ column, index })).filter(({ column }) => column.slot >= 0), rows = []
    eachRow(db, table, row => { rows.push([table.withoutRowid ? null : String(row.rowid), ...kept.map(({ index }) => canon(row.values[index], row.types[index]))]) }, { problems })
    out[table.name] = { columns: kept.map(({ column }) => column.name), ...(rows.length <= 40 ? { rows } : { count: rows.length, sha256: digest(rows) }) }
  }
  expect(problems).toEqual([])
  return out
}
const withLog = (name, log) => { const main = openDatabase(sample(name)); return applyLog(main, parseLog(log, main.pageSize)) }

describe('SQLite files read like the SQLite library reads them', () => {
  for (const [name, states] of Object.entries(golden.databases)) it(name, () => { expect(dump(openDatabase(sample(name)))).toEqual(states.main) })
  it('with a write-ahead log, ignoring the frames of an earlier log', () => {
    expect(dump(withLog('kanal.db', sample('kanal.db-wal')))).toEqual(golden.databases['kanal.db'].wal)
    expect(golden.databases['kanal.db'].wal).not.toEqual(golden.databases['kanal.db'].main)
  })
  it.each(golden.variants)('with a cut or changed log: $cut $flip', ({ cut, flip, rows }) => {
    const log = sample('kanal.db-wal').slice(0, cut)
    if (flip !== undefined) log[flip] ^= 0xff
    expect(dump(withLog('kanal.db', log))).toEqual(rows)
  })
  it('with a rollback journal: a hot one is undone, a finished one shows the state before', () => {
    expect(dump(withLog('kanal-hot.db', sample('kanal-hot.db-journal')))).toEqual(golden.databases['kanal-hot.db'].opened)
    expect(dump(withLog('kanal-persist.db', sample('kanal-persist.db-journal')))).toEqual(golden.databases['kanal-persist.db'].before)
  })
  it('lists log frames like SQLite Dissect, with valid checksums', () => {
    const log = parseWal(sample('kanal.db-wal'))
    expect(log.frames.map(frame => [frame.page, frame.commit, ...frame.salt, frame.state === 'committed'])).toEqual(golden.frames['kanal.db-wal'])
    expect(log.frames.filter(frame => frame.state === 'committed').every(frame => frame.checksum)).toBe(true)
    expect(log).toMatchObject({ headerOk: true, pageSize: 1024, warnings: [] })
  })
  it('converts times like the date functions of SQLite', () => {
    for (const [key, rows] of Object.entries(golden.times)) {
      const [name, table, column] = key.split('/'), view = databaseView(sample(name)), stamps = new Map(view.rows.filter(row => row.cells.table === table).map(row => [row.cells.rowid, row.stamp]))
      expect(rows.length).toBeGreaterThan(0)
      for (const [rowid, iso, ms] of rows) { const stamp = stamps.get(rowid); expect([stamp.iso.slice(0, 19), stamp.ms, stamp.source.split(':')[0]]).toEqual([iso, ms, column]) }
    }
    expect(golden.julian).toHaveLength(5)
    for (const [value, iso] of golden.julian) expect(new Date(stampOf(value, 'julian', 'seen_at').ms).toISOString(), String(value)).toBe(iso)
    expect(run(open('cli-dates.db'), 'sqlite.rows', { ref: 'EV-001', table: 'log' }).rows[0].times.seen_at).toMatchObject({ iso: '2026-03-02T09:41:57Z', raw: '2461101.90413194', unit: 'julian', basis: 'values', source: 'seen_at: Julian day number' })
  })
})

describe('deleted rows', () => {
  const found = new Map()
  const recover = name => { if (!found.has(name)) found.set(name, recoverRows(openDatabase(sample(name)))); return found.get(name) }
  // An INTEGER PRIMARY KEY is stored as NULL because the rowid holds its value.
  const valuesOf = (row, rowid) => row.layout.table.columns.filter(column => column.slot >= 0).map(column => column.alias ? canon(rowid, 'integer') : canon(row.values[column.slot], serialClass(row.types[column.slot])))
  const keyless = removed => removed.filter(([, key]) => Array.isArray(key)), keyed = removed => removed.filter(([, key]) => !Array.isArray(key))
  /** Whether a carved row of a WITHOUT ROWID table says only what the deleted row said. Two text columns can run together. */
  function fits(row, values) {
    const own = row.values.map((value, slot) => row.lost.includes(row.layout.columns[slot].name) ? undefined : canon(value, serialClass(row.types[slot])))
    const start = values.slice(0, row.lost.length).filter(value => value?.[0] === 't').map(value => value[1]).join('')
    return own.every((value, slot) => value === undefined || JSON.stringify(value) === JSON.stringify(values[slot])) && (!row.remains || row.remains.startsWith(start) || start.startsWith(row.remains))
  }
  it.each(Object.entries(golden.removed))('%s: every row that is still complete in the file is found with its values', (name, removed) => {
    // The writer searched the bytes of each deleted row in the finished files, independently of any page structure.
    const log = existsSync(new URL(`${name}-wal.gz`, dir)) ? sample(`${name}-wal`) : null, main = openDatabase(sample(name))
    const { rows } = log ? recoverRows(main, parseLog(log, main.pageSize)) : recover(name), byId = new Map(rows.flatMap(row => [row.id, ...row.also].map(id => [id, row])))
    const live = new Set(databaseView(sample(name)).rows.map(row => row.id))
    for (const [table, key, values, ids] of removed) for (const id of ids) {
      const row = byId.get(id), what = `${table}/${key} at ${id}`
      // A row that only the log deletes is still an ordinary row of the main file.
      if (!id.startsWith('recovered/')) { expect(live.has(id), what).toBe(true); continue }
      expect(row?.table, what).toBe(table)
      if (Array.isArray(key)) { expect(fits(row, values), what).toBe(true); continue }
      expect(digest(valuesOf(row, key)).slice(0, 16), what).toBe(values)
      if (row.rowid !== null) expect(Number(row.rowid), what).toBe(key)
    }
  })
  it('invents no rows: a table never has more candidates than deleted rows, apart from single fragments', () => {
    for (const [name, removed] of Object.entries(golden.removed).filter(([name]) => !golden.databases[name].wal)) for (const table of new Set(keyed(removed).map(([owner]) => owner))) {
      const gone = new Set(removed.filter(([owner]) => owner === table).map(([, rowid]) => String(rowid))), rows = recover(name).rows.filter(row => row.table === table)
      expect(rows.filter(row => row.completeness !== 'partial').length, `${name} ${table}`).toBeLessThanOrEqual(gone.size)
      expect(rows.length, `${name} ${table}`).toBeLessThanOrEqual(gone.size + 1)
      expect(rows.filter(row => row.rowid !== null && !gone.has(row.rowid)).map(row => row.id)).toEqual([])
    }
  })
  it('says nothing about a WITHOUT ROWID table that a deleted row did not say', () => {
    for (const [name, removed] of Object.entries(golden.removed)) {
      const gone = keyless(removed), rows = gone.length ? recover(name).rows.filter(row => row.table === 'settings') : []
      expect(rows.filter(row => !gone.some(([, , values]) => fits(row, values))).map(row => row.id), name).toEqual([])
      expect(rows.length, name).toBeLessThanOrEqual(gone.length + 1)
    }
  })
  it('offers the carved rows of the main file as records of their own type', () => {
    const { vfs } = open('history.db'), view = records(vfs, 'EV-001', { type: 'sqlite-recovered' })
    expect(view.rows).toHaveLength(4)
    expect(view.rows.find(row => row.cells.table === 'visits')).toMatchObject({ ref: expect.stringMatching(/^EV-001#recovered\/\d+-\d+$/), kind: 'Recovered: Page visit', cells: { missing: 'id', completeness: 'rowid lost' }, stamp: { source: 'visit_time: WebKit µs since 1601' } })
    expect(view.warnings[0]).toMatch(/can be wrong/)
  })
  it('finds every deleted row that SQLite Dissect carves, and more', () => {
    let theirsInAll = 0, inAll = 0
    for (const [name, tables] of Object.entries(golden.carving)) for (const [table, { deleted_rows_found: theirs }] of Object.entries(tables)) {
      const complete = new Set(golden.removed[name].filter(([owner, , , ids]) => owner === table && ids.length).map(([, rowid]) => rowid))
      expect(theirs.map(([rowid]) => rowid).filter(rowid => !complete.has(rowid))).toEqual([])
      theirsInAll += theirs.length; inAll += complete.size
    }
    expect(theirsInAll).toBeGreaterThan(600)
    expect(inAll).toBeGreaterThan(theirsInAll)
  })
  it('reads a dropped table like .recover of the sqlite3 program', () => {
    const { rows } = recover('dropped.db'), mine = rows.filter(row => row.table === 'messages').map(row => [Number(row.rowid), ...valuesOf(row, row.rowid)]).sort((a, b) => a[0] - b[0])
    // .recover leaves the INTEGER PRIMARY KEY column empty and gives the rowid beside it.
    expect(mine.map(([rowid, , ...values]) => [rowid, ...values])).toEqual(golden.dropped.map(([, rowid, , ...values]) => [rowid, ...values]))
    expect(rows.find(row => row.table === 'messages')).toMatchObject({ dropped: true, basis: 'layout', completeness: 'complete' })
  })
  it('finds nothing where nothing was deleted or where secure_delete overwrote it', () => {
    for (const name of ['contacts2.db', 'cli-utf16le.db', 'cli-utf16be.db', 'cli-64k.db', 'cli-dates.db']) expect(recover(name).rows, name).toEqual([])
    expect(recover('secure.db').rows.filter(row => row.table === 'messages')).toEqual([])
  })
  it('says which rows are older versions, which are incomplete, and never lists them with live rows', () => {
    const state = open('carve-1k.db'), result = run(state, 'sqlite.recover', { ref: 'EV-001', table: 'messages', limit: 500 })
    // The viewer writes the same text out, because only literal texts are translated.
    expect(result.caveat).toMatch(/can be wrong/)
    expect(readFileSync(new URL('../../../features/forensics/lab/viewers/TablesView.jsx', import.meta.url), 'utf8')).toContain(CAVEAT)
    expect(new Set(result.rows.map(row => row.completeness)).size).toBeGreaterThan(1)
    for (const row of result.rows.filter(item => item.completeness !== 'complete')) expect(row.missing.length + row.inferred.length, row.id).toBeGreaterThan(0)
    const live = run(state, 'sqlite.rows', { ref: 'EV-001', table: 'messages', limit: 5000 }).rows
    expect(live.filter(row => row.id.startsWith('recovered/'))).toEqual([])
    const gone = new Set(golden.removed['carve-1k.db'].filter(([table]) => table === 'messages').map(([, key]) => String(key)))
    expect(live.some(row => gone.has(row.rowid))).toBe(false)
    // Every complete candidate with a rowid is a deleted row, or says that a row with this number still exists.
    for (const row of result.rows.filter(item => item.completeness === 'complete')) expect(gone.has(row.rowid) || row.relation !== 'none', row.id).toBe(true)
  })
  it('finds a row that existed only between two transactions of the log', () => {
    const state = open('kanal.db', 'kanal.db-wal'), { rows } = run(state, 'sqlite.recover', { ref: 'EV-001', wal: 'EV-002' }), row = rows.find(item => item.cells.body === 'only in the log')
    expect(row).toMatchObject({ table: 'messages', rowid: '71', completeness: 'complete', relation: 'none', from: 'wal', file: 'EV-002', region: 'unallocated space', holder: 'page in use', times: { sent_at: { unit: 'unix-ms', basis: 'values', raw: '1772451111222' } }, events: [{ kind: 'Recovered: Message sent', iso: '2026-03-02T11:31:51.222Z' }, { kind: 'Recovered: Message received' }] })
    expect(run(state, 'sqlite.locate', { ref: 'EV-001', record: row.also[0] ?? row.ref, wal: 'EV-002' })).toEqual({ table: null, index: rows.indexOf(row) })
    expect(text(sample('kanal.db-wal').subarray(row.fileOffset, row.fileOffset + row.length))).toContain('only in the log')
    expect(rows.find(item => item.rowid === '29')).toMatchObject({ relation: 'earlier version', current: 'EV-001#messages/29', source: 'stale log frame', cells: { read_at: 1772441820000 }, differs: { read_at: 1772440000029 } })
  })
})

describe('database operations', () => {
  it('describes the schema, the pages and the time columns', () => {
    const schema = run(open('history.db'), 'sqlite.schema', { ref: 'EV-001' }), visits = schema.tables.find(table => table.name === 'visits')
    expect(schema).toMatchObject({ application: 'Chromium history', pageSize: 4096, pages: 15, encoding: 'UTF-8', journalMode: 'rollback journal', freelist: { pages: 0 }, library: '3.46.0', log: null, logs: [], warnings: [] })
    expect(visits).toMatchObject({ rows: 35, internal: false })
    expect(visits.columns.find(column => column.name === 'visit_time')).toMatchObject({ type: 'INTEGER', unit: 'webkit', unitBasis: 'schema' })
    expect(schema.indexes.map(index => index.name)).toContain('visits_time_index')
    const mixed = run(open('cli-mixed.db'), 'sqlite.schema', { ref: 'EV-001' })
    expect(mixed).toMatchObject({ autoVacuum: 'full', views: [{ name: 'vw' }], triggers: [{ name: 'trg' }], virtualTables: [{ name: 'fts' }] })
    expect(mixed.usage).toMatchObject({ 'pointer map': 5, overflow: 308 })
    expect(Object.values(mixed.usage).reduce((sum, count) => sum + count)).toBe(mixed.pages)
    expect(run(open('dropped.db'), 'sqlite.schema', { ref: 'EV-001' }).freelist.pages).toBeGreaterThan(5)
  })
  it('pages, filters and converts rows', () => {
    const state = open('history.db'), all = run(state, 'sqlite.rows', { ref: 'EV-001', table: 'visits', offset: 30, limit: 3 })
    expect(all).toMatchObject({ total: 35, matched: 35, state: 'main' })
    expect(all.rows).toHaveLength(3)
    const [row] = run(state, 'sqlite.rows', { ref: 'EV-001', table: 'visits', query: 'id:38' }).rows
    expect(row).toMatchObject({ ref: 'EV-001#visits/38', rowid: '38', change: null, text: 'Visited https://files.example/get (link, redirect by the server, from visit 37)', times: { visit_time: { iso: '2026-03-02T11:02:00Z', source: 'visit_time: WebKit µs since 1601' } } })
    expect(row.cells.visit_time).toBe('13416922920000000')
    const other = run(state, 'sqlite.rows', { ref: 'EV-001', table: 'visits', query: 'id:38', units: { visit_time: '', visit_duration: 'unix-s' } }).rows[0]
    expect(other).toMatchObject({ times: {}, events: [] })
    const shifted = run(state, 'sqlite.rows', { ref: 'EV-001', table: 'visits', query: 'id:38', clock: { offsetMinutes: 0, skewSeconds: 60 } }).rows[0]
    expect(Math.abs(shifted.times.visit_time.ms - row.times.visit_time.ms)).toBe(60000)
    expect(() => run(state, 'sqlite.rows', { ref: 'EV-001', table: 'nothing' })).toThrow(/no table nothing/)
    expect(run(state, 'sqlite.locate', { ref: 'EV-001', record: 'EV-001#visits/38' })).toEqual({ table: 'visits', index: 34 })
  })
  it('compares the main file with the write-ahead log', () => {
    const state = open('kanal.db', 'kanal.db-wal'), view = run(state, 'sqlite.wal', { ref: 'EV-001', wal: 'EV-002' })
    expect(view).toMatchObject({ ref: 'EV-001', log: { ref: 'EV-002', kind: 'wal', frames: 19, committed: 8, commits: 3 }, total: 19, counts: { added: 0, changed: 2, deleted: 2 } })
    expect(view.changes.map(change => [change.ref, change.change, change.columns.join()])).toEqual([['EV-001#messages/30', 'deleted', ''], ['EV-001#messages/31', 'deleted', ''], ['EV-001#messages/33@wal', 'changed', 'body,deleted'], ['EV-001#sqlite_sequence/1@wal', 'changed', 'seq']])
    expect(view.transactions.map(item => item.changes.filter(change => change.table === 'messages').map(change => `${change.change} ${change.rowid}`))).toEqual([['deleted 30', 'deleted 31'], ['changed 33', 'added 71'], ['deleted 71']])
    expect(view.frames[8]).toMatchObject({ id: 'frame/9', ref: 'EV-002#frame/9', page: 7, owner: 'messages', state: 'stale', current: false })
    const rows = which => run(state, 'sqlite.rows', { ref: 'EV-001', wal: 'EV-002', state: which, table: 'messages', limit: 200 }).rows
    expect(rows('main').filter(row => row.change).map(row => `${row.id} ${row.change} ${row.from}`)).toEqual(['messages/30 deleted main', 'messages/31 deleted main', 'messages/33 changed main'])
    expect(rows('wal').filter(row => row.change).map(row => `${row.id} ${row.change} ${row.from} ${row.frame}`)).toEqual(['messages/33@wal changed wal 6'])
    expect(run(state, 'sqlite.locate', { ref: 'EV-001', record: 'EV-001#messages/33@wal', wal: 'EV-002' })).toEqual({ table: 'messages', index: 29 })
  })
  it('never opens another version of a row than the reference names', () => {
    const state = open('kanal.db', 'kanal.db-wal', 'kanal-hot.db-journal')
    for (const wal of [null, 'EV-003']) {
      expect(() => run(state, 'sqlite.locate', { ref: 'EV-001', record: 'EV-001#messages/33@wal', wal })).toThrow(/state with the write-ahead log/)
      expect(() => run(state, 'sqlite.hexAt', { ref: 'EV-001#messages/33@wal', wal })).toThrow(/state with the write-ahead log/)
    }
  })
  it('reads a database whose tables are only in the log', () => {
    const state = open('young.db', 'young.db-wal'), alone = run(state, 'sqlite.schema', { ref: 'EV-001' }), both = run(state, 'sqlite.schema', { ref: 'EV-001', wal: 'EV-002' })
    expect([alone.pages, alone.tables.map(table => table.name), alone.logs.map(log => log.ref)]).toEqual([1, ['sqlite_schema'], ['EV-002']])
    expect(both.tables.find(table => table.name === 'messages').rows).toBe(11)
    expect(records(open('young.db').vfs, 'EV-001')).toMatchObject({ rows: [], info: { Rows: 0 }, warnings: [expect.stringContaining('main file only')] })
    expect(records(state.vfs, 'EV-001').rows.filter(row => row.cells.table === 'messages').map(row => row.id)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1).filter(id => id !== 5).map(id => `messages/${id}@wal`))
    expect(() => run(state, 'sqlite.rows', { ref: 'EV-001', table: 'messages' })).toThrow(/no table messages/)
    const { rows } = run(state, 'sqlite.rows', { ref: 'EV-001', wal: 'EV-002', table: 'messages', limit: 3 })
    expect(rows.map(row => `${row.id} ${row.change}`)).toEqual(['messages/1@wal added', 'messages/2@wal added', 'messages/3@wal added'])
    const view = run(state, 'sqlite.wal', { ref: 'EV-001', wal: 'EV-002' })
    expect(view.transactions.map(item => item.changes.filter(change => change.table === 'messages').length)).toEqual([12, 2])
    // The existing row is named in the state that holds it, together with what differs there.
    expect(run(state, 'sqlite.recover', { ref: 'EV-001', wal: 'EV-002' }).rows.toSorted((a, b) => a.rowid - b.rowid)).toMatchObject([
      { table: 'messages', rowid: '3', relation: 'earlier version', current: 'EV-001#messages/3@wal', cells: { read_at: 1772438700000 }, differs: { read_at: 1772440000003 } },
      { table: 'messages', rowid: '5', relation: 'none', current: null, differs: {}, source: 'replaced log frame' },
    ])
  })
  it('lists the frames of a log that was opened on its own', () => {
    const alone = (name, type) => records(open(name).vfs, 'EV-001', { type }), log = alone('kanal.db-wal', 'sqlite-wal'), journal = alone('kanal-hot.db-journal', 'sqlite-journal')
    expect(log).toMatchObject({ title: 'SQLite write-ahead log', info: { 'Page size': 1024, Frames: golden.frames['kanal.db-wal'].length } })
    expect(log.rows.map(row => [row.id, Number(row.cells.page)])).toEqual(golden.frames['kanal.db-wal'].map((frame, i) => [`frame/${i + 1}`, frame.page ?? frame[0]]))
    expect(journal).toMatchObject({ title: 'SQLite rollback journal', columns: ['frame', 'page', 'content', 'checksum'], info: { 'Page images': 3, 'Pages before the transaction': 11 } })
    expect(journal.rows[0]).toMatchObject({ ref: 'EV-001#frame/1', cells: { content: 'index leaf page with 50 cells', checksum: 'valid' }, text: 'Page 6 as it was before the last transaction' })
    // A finished journal has lost its header, and with it the page size. Only the database next to it helps.
    expect(() => alone('kanal-persist.db-journal', 'sqlite-journal')).toThrow(/page size has to come from the database/)
  })
  it('names rows that only a rollback journal still has', () => {
    const state = open('kanal-hot.db', 'kanal-hot.db-journal'), view = run(state, 'sqlite.wal', { ref: 'EV-001', wal: 'EV-002' })
    expect(view.log).toMatchObject({ kind: 'journal', hot: true, frames: 3 })
    expect(view.changes.map(change => `${change.ref} ${change.change}`)).toEqual([20, 21, 22, 23, 24].map(id => `EV-001#messages/${id}@journal deleted`))
    const { rows } = run(state, 'sqlite.rows', { ref: 'EV-001', wal: 'EV-002', table: 'messages', limit: 200 })
    expect(rows.filter(row => row.change).map(row => row.id)).toEqual(view.changes.map(change => change.id + '@journal'))
    expect(run(state, 'sqlite.hexAt', { ref: 'EV-001', id: 'messages/20@journal', wal: 'EV-002' })).toMatchObject({ ref: 'EV-002', live: true })
    expect(() => run(state, 'sqlite.hexAt', { ref: 'EV-001', id: 'messages/20@wal', wal: 'EV-002' })).toThrow(/write-ahead log/)
  })
  it('points at the bytes of a row, also when it continues on overflow pages', () => {
    const state = open('cli-mixed.db', 'kanal.db', 'kanal.db-wal'), long = run(state, 'sqlite.hexAt', { ref: 'EV-001', id: 'long/60' }), body = long.parts.find(part => part.name === 'body')
    expect(body.continues.length).toBeGreaterThan(2)
    expect(text(concat([body, ...body.continues].map(({ offset, length }) => sample('cli-mixed.db').subarray(offset, offset + length))))).toBe(`${'a'.repeat(2220)}60`)
    const row = run(state, 'sqlite.hexAt', { ref: 'EV-002', id: 'messages/33@wal', wal: 'EV-003' }), part = row.parts.find(item => item.name === 'body')
    expect([row.ref, row.frame, text(sample('kanal.db-wal').subarray(part.offset, part.offset + part.length))]).toEqual(['EV-003', 6, 'changed later'])
    const recovered = run(state, 'sqlite.recover', { ref: 'EV-002', wal: 'EV-003' }).rows[0]
    expect(run(state, 'sqlite.hexAt', { ref: 'EV-002', id: recovered.id, wal: 'EV-003' })).toMatchObject({ offset: recovered.fileOffset, length: recovered.length, live: false })
  })
  it('gives every row one reference that survives parsing', () => {
    const backup = open('ios-backup.zip'), hashed = run(backup, 'ios.files', { ref: 'EV-001' }).files.find(file => file.path === 'Library/SMS/sms.db').ref
    const sources = [[open('cli-utf16be.db'), 'EV-001'], [open('cli-mixed.db'), 'EV-001'], [open('kanal.ab'), 'EV-001:/apps/example.kanal.chat/db/kanal.db'], [backup, hashed], [backup, 'EV-001:/00000000-DEMO/Manifest.db']]
    for (const [state, ref] of sources) {
      const wal = run(state, 'sqlite.schema', { ref }).logs.find(log => log.exact)?.ref ?? null, { rows } = records(state.vfs, ref), recovered = run(state, 'sqlite.recover', { ref, wal }).rows
      expect(rows.length).toBeGreaterThan(0)
      for (const row of [...rows, ...recovered]) { expect(formatRef(parseRef(row.ref))).toBe(row.ref); expect(parseRef(row.ref)).toMatchObject({ ...parseRef(ref), record: row.id }) }
      expect(new Set(rows.map(row => row.ref)).size).toBe(rows.length)
      for (const row of rows.slice(-3)) expect(run(state, 'sqlite.hexAt', { ref: row.ref, wal })).toMatchObject({ id: row.id, ref: row.id.endsWith('@wal') ? wal : ref, live: true })
    }
    expect(records(sources[0][0].vfs, 'EV-001').rows.map(row => row.id)).toContain('t/a%2Fb%23c%3Ad%40e%25f%2Cg')
  })
  it('keeps whole numbers beyond 2^53 exact', () => {
    const { rows } = run(open('cli-mixed.db'), 'sqlite.rows', { ref: 'EV-001', table: 'types' })
    expect(rows.slice(13).map(row => row.cells.i)).toEqual(['9223372036854775807', '-9223372036854775808', '9007199254740993'])
    expect(rows.slice(10, 13).map(row => row.cells.i)).toEqual([2147483648, 140737488355327, 140737488355328])
    const state = open('cli-mixed.db')
    expect(run(state, 'sqlite.hexAt', { ref: 'EV-001#types/16' }).parts.find(part => part.name === 'i').value).toBe('9007199254740993')
    expect(run(state, 'records.open', { ref: 'EV-001', query: 'table:types' }).rows[14].cells.i).toBe('-9223372036854775808')
  })
})

describe('record view of a database', () => {
  it('writes sentences for known schemas and names the assumed unit for others', () => {
    const first = (name, table) => databaseView(sample(name)).rows.find(row => row.cells.table === table)
    expect(first('history.db', 'downloads')).toMatchObject({ id: 'downloads/1', kind: 'Download started', text: 'Download of C:\\Users\\dina\\Downloads\\tides.pdf from https://cdn.files.example/tides.pdf: complete, 48213 of 48213 bytes', events: [{ kind: 'Download finished' }] })
    expect(first('places.sqlite', 'moz_historyvisits').text).toBe('Visited "harbor page" https://harbor.example/ (link)')
    expect(first('cookies.db', 'cookies')).toMatchObject({ kind: 'Cookie created', text: 'Cookie session_0 for .harbor.example/' })
    expect(first('mmssms.db', 'sms').text).toBe('To +12025550143: harbor invoice crane schedule no 0 (sent)')
    expect(first('sms.db', 'message')).toMatchObject({ kind: 'Message sent', text: 'To +12025550143: harbor invoice crane 🙂0', stamp: { iso: '2026-03-02T08:00:00.250Z', source: 'date: Mac absolute nanoseconds since 2001' } })
    const chat = databaseView(sample('kanal.db'))
    expect(chat.info['Time columns']).toContain('messages.sent_at: Unix milliseconds (assumed from name and values)')
    expect(chat.warnings).toEqual([expect.stringContaining('main file only')])
    expect(transitionText(0x30000000 | 0x02000000 | 1)).toBe('typed address, address bar')
  })
  it('adds rows that differ in the log when the caller gives it the evidence', () => {
    const { vfs } = open('kanal.db', 'kanal.db-wal'), view = databaseView(sample('kanal.db'), { ref: 'EV-001', vfs }), state = id => view.rows.find(row => row.id === id)?.cells.state
    expect([state('messages/30'), state('messages/33'), state('messages/33@wal'), state('messages/34')]).toEqual(['main file, deleted in the log', 'main file, changed in the log', 'log: changed', 'main file'])
  })
  it('uses the log beside a database for the timeline and for proofs, and shows a damaged one as left out', () => {
    const { vfs } = open('kanal.db', 'kanal.db-wal'), view = records(vfs, 'EV-001')
    expect(view).toMatchObject({ info: { Rows: 73, 'Write-ahead log': 'kanal.db-wal, 4 rows differ' }, warnings: [expect.stringContaining('4 rows differ')] })
    // A message has several times (sent, received, read), so its reference can occur more than once in a timeline.
    expect(Object.fromEntries(eventsOf(vfs, 'EV-001').filter(event => /messages\/3[03]/.test(event.ref)).map(event => [event.ref, event.text]))).toEqual({
      'EV-001#messages/30': 'sekar: anchor rope signal lantern chart #29', 'EV-001#messages/33': 'sekar: anchor rope signal lantern chart harbor invoice crane #32', 'EV-001#messages/33@wal': 'sekar: changed later (marked as deleted)',
    })
    const carved = records(vfs, 'EV-001', { type: 'sqlite-recovered' }), alone = records(open('kanal.db').vfs, 'EV-001', { type: 'sqlite-recovered' })
    expect(carved.rows.some(row => row.id.startsWith('recovered/wal'))).toBe(true)
    expect(alone.rows.some(row => row.id.startsWith('recovered/wal'))).toBe(false)
    const with_ = log => records(open('kanal.db', ['kanal.db-wal', log]).vfs, 'EV-001')
    for (const log of [new Uint8Array(0), sample('kanal.db-wal').slice(0, 32)]) expect(with_(log)).toMatchObject({ info: { Rows: 73, 'Write-ahead log': 'kanal.db-wal, 0 rows differ' }, warnings: [] })
    const otherSize = sample('kanal.db-wal').slice(); otherSize[10] = 8
    for (const [log, reason] of [[new Uint8Array(4096), 'Not an SQLite'], [sample('kanal.db-wal').slice(0, 20), 'Not an SQLite'], [otherSize, 'The log has 2048-byte pages']]) expect(with_(log)).toMatchObject({ info: { Rows: 73 }, warnings: [expect.stringContaining(`was left out: ${reason}`), expect.stringContaining('main file only')] })
    expect(() => run(open('kanal.db', ['kanal.db-wal', new Uint8Array(4096)]), 'sqlite.wal', { ref: 'EV-001', wal: 'EV-002' })).toThrow(/Not an SQLite write-ahead log/)
    expect(run(open('kanal.db', ['kanal.db-wal', new Uint8Array(0)]), 'sqlite.wal', { ref: 'EV-001', wal: 'EV-002' })).toMatchObject({ total: 0, changes: [], log: { kind: 'wal', frames: 0 }, warnings: [expect.stringContaining('nothing is missing')] })
  })
  it('never applies a log of doubtful origin by itself', () => {
    const rows = (state, ref) => records(state.vfs, ref).rows.filter(row => row.id.endsWith('@wal')).length
    // Two items with the same name can come from two devices. A database in a container only trusts its own folder.
    const twice = open('kanal.db', 'kanal.db-wal', 'kanal.db-wal')
    expect([rows(twice, 'EV-001'), records(twice.vfs, 'EV-001').warnings[0]]).toEqual([0, 'Several log files fit by name. Choose the right one in the Tables tab'])
    expect(rows(open('kanal.ab'), 'EV-001:/apps/example.kanal.chat/db/kanal.db')).toBeGreaterThan(0)
    const hash = '932e17c5dbf93596593e70c30f9d6f3b41be3f95', stored = `EV-001:/00000000-DEMO/93/${hash}`, apart = open('ios-backup.zip', [`${hash}-wal`, sample('kanal.db-wal')])
    expect(logFiles(apart.vfs, stored)).toMatchObject([{ ref: 'EV-002', exact: true, place: 'evidence item' }])
    expect([rows(apart, stored), records(apart.vfs, stored).warnings]).toEqual([0, []])
    expect(records(open('kanal-hot.db', 'kanal-hot.db-journal').vfs, 'EV-001').warnings).toEqual([expect.stringContaining('SQLite would undo the last transaction')])
    expect(records(open('kanal-persist.db', 'kanal-persist.db-journal').vfs, 'EV-001').warnings).toEqual([])
  })
  it('finds logs beside a database in a container and among evidence items', () => {
    const { vfs, store } = open('kanal.ab', 'kanal.db', 'kanal.db-wal', 'kanal-hot.db-journal')
    expect(logFiles(vfs, 'EV-001:/apps/example.kanal.chat/db/kanal.db').map(item => [item.ref, item.place, item.exact])).toEqual([['EV-001:/apps/example.kanal.chat/db/kanal.db-wal', 'same folder', true], ['EV-003', 'evidence item', true], ['EV-004', 'evidence item', false]])
    store.addDerived({ parent: 'EV-001', name: 'exported', method: 'export', data: sample('kanal.db-wal') })
    expect(logFiles(vfs, 'EV-002').map(item => [item.ref, item.kind, item.place])).toEqual([['EV-003', 'wal', 'evidence item'], ['EV-004', 'journal', 'evidence item'], ['DV-001', 'wal', 'extracted file']])
  })
  it('assumes a unit only when name and all values fit', () => {
    expect(guessUnit('created_at', [1772438400, 1772438500])).toBe('unix-s')
    expect(guessUnit('lastSyncAt', ['2026-03-02 09:41:57'])).toBe('iso')
    expect(guessUnit('created_at', [1772438400, 12])).toBeNull()
    expect(guessUnit('duration_ms', [1772438400000])).toBeNull()
    expect(guessUnit('amount', [1772438400])).toBeNull()
    expect([guessUnit('seen_at', [2461101.904, 2461102]), guessUnit('seen_at', [2461101, 2461102]), guessUnit('weight', [2461101.904])]).toEqual(['julian', null, null])
    // A FILETIME of today is in the range of Mac nanoseconds of 2005, before Apple stored nanoseconds.
    expect(guessUnit('modified', [134169120000000000n])).toBe('filetime')
    expect(guessUnit('date', [794131200250000000n])).toBe('mac-ns')
    expect(stampOf('794131200250000000', 'mac-ns', 'date')).toMatchObject({ ms: 1772438400250, source: 'date: Mac absolute nanoseconds since 2001' })
    expect(stampOf(0, 'webkit', 'last_visit_time')).toBeNull()
  })
  it('understands how tables are declared', () => {
    const table = parseTable('CREATE TABLE "a""b" (/* key */ id INTEGER PRIMARY KEY AUTOINCREMENT, [two words] VARCHAR(20,3) DEFAULT \'x,y)\', n AS (id*2), -- note\n UNIQUE([two words]))')
    expect(table.name).toBe('a"b')
    expect(table.columns.map(column => [column.name, column.type, column.alias, column.generated])).toEqual([['id', 'INTEGER', true, null], ['two words', 'VARCHAR(20,3)', false, null], ['n', '', false, 'virtual']])
  })
})

describe('property lists', () => {
  it.each(Object.entries(golden.plists))('%s reads like plistlib and plutil', (name, expected) => {
    expect(run(open(name), 'plist.tree', { ref: 'EV-001' })).toMatchObject({ json: expected, archiver: null, warnings: [] })
  })
  it.each(Object.entries(golden.archives))('%s: objects like plistlib, joined like nska_deserialize', (name, { objects, unwrapped }) => {
    const raw = run(open(name), 'plist.tree', { ref: 'EV-001', raw: true }), joined = run(open(name), 'plist.tree', { ref: 'EV-001' })
    expect(raw.json.$objects).toEqual(objects)
    expect(joined).toMatchObject({ archiver: 'NSKeyedArchiver', warnings: [] })
    // nska_deserialize 1.5.1 shows nil as an empty string and leaves these Foundation classes as dictionaries; the class
    // name of an application object is our addition.
    const same = value => {
      if (value === null || (value && typeof value === 'object' && !Object.keys(value).length)) return ''
      if (Array.isArray(value)) return value.map(same)
      if (typeof value !== 'object') return value
      if (value['NS.data']) return same(value['NS.data'])
      if (typeof value['NS.relative'] === 'string') return value['NS.relative']
      return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$class').map(([key, item]) => [key, same(item)]))
    }
    expect(same(joined.json)).toEqual(same(unwrapped))
  })
  it('lists flat rows with references, times and nested lists', () => {
    const state = open('settings-binary.plist'), view = records(state.vfs, 'EV-001'), row = id => view.rows.find(item => item.id === id)
    expect(row('key/Last Sync')).toMatchObject({ ref: 'EV-001#key/Last Sync', cells: { type: 'date', value: '2026-03-02T08:00:00Z' }, stamp: { ms: 1772438400000 } })
    expect(row('key/lastBackupAt')).toMatchObject({ stamp: { source: 'lastBackupAt: Unix seconds' }, cells: { time: expect.stringContaining('if the unit is Unix seconds') } })
    expect(row('key/Slash%2FKey%231%3Ax').cells.key).toBe('Slash/Key#1:x')
    expect(row('key/Token').cells.value).toMatch(/^40 bytes: 000102/)
    expect(row('key/Nested/(plist)/inner/2/deep').stamp.iso).toBe('2026-03-02T08:00:00Z')
    for (const item of view.rows) expect(formatRef(parseRef(item.ref))).toBe(item.ref)
  })
  it('reads Android preferences', () => {
    const { rows } = apps.readers['android-prefs'](sample('prefs.xml')), names = { int: 'integer', long: 'integer', float: 'real number', boolean: 'boolean', string: 'string' }
    for (const [kind, name, value] of golden.preferences) {
      if (kind === 'set') expect(rows.filter(row => row.id.startsWith(`key/${name}/`)).map(row => row.cells.value)).toEqual(value)
      else expect(rows.find(row => row.id === `key/${name}`).cells).toMatchObject({ type: names[kind], value })
    }
    expect(rows.find(row => row.id === 'key/last_sync').stamp.iso).toBe('2026-03-02T08:30:15.123Z')
  })
  it('refuses loops and says what an XML list cannot hold', () => {
    // An array that contains itself: object 0 is an array with one reference to object 0.
    const loop = Uint8Array.of(...encode('bplist00'), 0xa1, 0, 8, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10)
    expect(() => readPlist(loop)).toThrow(/itself|loop|depth/i)
    expect(jsonOf(readPlist(encode('<plist version="1.0"><dict><key>a</key><integer>0x10</integer><key>a</key><true/></dict></plist>')).root)).toBeTypeOf('object')
  })
})

describe('mobile backups', () => {
  it.each(Object.entries(golden.android))('%s: header and files like zlib and tarfile', (name, { header, members }) => {
    const { vfs } = open(name), view = list(vfs, 'EV-001'), files = view.entries.filter(entry => entry.type === 'file')
    expect(view).toMatchObject({ type: 'android-backup', info: { 'Format version': Number(header[0]), Compressed: header[1] === '1' ? 'yes' : 'no', Encryption: 'none' } })
    expect(files.map(entry => [entry.path.slice(1), entry.size, entry.mode & 0o7777, entry.uid, entry.times.modified.ms / 1000, sha256Hex(resolve(vfs, entry.ref).bytes())])).toEqual(members)
  })
  it('opens a database inside the backup together with its log', () => {
    const state = open('kanal.ab'), ref = 'EV-001:/apps/example.kanal.chat/db/kanal.db', { logs } = run(state, 'sqlite.schema', { ref })
    expect(run(state, 'sqlite.rows', { ref, wal: logs[0].ref, table: 'messages', query: 'body:"changed later"' }).rows[0].ref).toBe(`${ref}#messages/33@wal`)
    expect(records(state.vfs, 'EV-001:/apps/example.kanal.chat/sp/settings.xml', { type: 'android-prefs' }).rows).toHaveLength(2)
  })
  it('reports an encrypted Android backup instead of guessing', () => {
    const view = apps.openers['android-backup'](encode(`ANDROID BACKUP\n5\n1\nAES-256\n${'0'.repeat(128)}\n${'1'.repeat(128)}\n10000\n${'2'.repeat(32)}\n${'3'.repeat(192)}\nciphertext`))
    expect(view).toMatchObject({ entries: [], info: { Encryption: 'AES-256' } })
    expect(view.warnings.join()).toMatch(/not supported/)
  })
  it('lists an iTunes backup by device path and names the files it lacks', () => {
    const state = open('ios-backup.zip'), view = run(state, 'ios.files', { ref: 'EV-001' })
    expect(view).toMatchObject({ folder: '/00000000-DEMO', encrypted: false, total: golden.ios.files.length, unlisted: [], warnings: [], info: { 'Device name': golden.ios.info['Device Name'], 'iOS version': golden.ios.info['Product Version'] } })
    expect(view.files.map(file => ({ id: file.id, domain: file.domain, path: file.path, flags: file.kind === 'directory' ? 2 : 1, size: file.size, mode: file.mode, uid: file.uid, inode: file.inode, protection: file.protection, times: Object.values(file.times).map(iso => Date.parse(iso) / 1000), present: file.present, idMatches: file.idMatches })))
      .toEqual(golden.ios.files.map(({ id, domain, path, flags, meta, present }) => ({ id, domain, path, flags, size: meta.Size, mode: meta.Mode, uid: meta.UserID, inode: meta.InodeNumber, protection: meta.ProtectionClass, times: [meta.Birth, meta.LastModified, meta.LastStatusChange], present, idMatches: true })))
    expect(view.listedOnly).toEqual([expect.objectContaining({ path: 'Media/DCIM/100APPLE/IMG_0007.HEIC' })])
    const messages = view.files.find(file => file.path.endsWith('sms.db'))
    expect(run(state, 'sqlite.schema', { ref: messages.ref }).application).toBe('iOS messages')
    expect(run(state, 'ios.files', { ref: view.index, query: 'sms' })).toMatchObject({ matched: 2, total: 5 })
    expect(() => run(open('kanal.ab'), 'ios.files', { ref: 'EV-001' })).toThrow(/No Manifest.db/)
  })
  it('offers the same files under their device paths when it opens the backup itself', () => {
    const view = apps.openers['ios-backup'](sample('ios-backup.zip')), file = view.entries.find(entry => entry.path === '/$Device/HomeDomain/Library/SMS/sms.db')
    expect(sha256Hex(file.read())).toBe(sha256Hex(sample('sms.db')))
    expect(file.times.modified.iso).toBe('2026-03-02T11:00:00Z')
  })
  it('calculates file ids like shasum', () => {
    for (const [name, id] of Object.entries(golden.ios.known_ids)) { const at = name.indexOf('-'); expect(backupFileId(name.slice(0, at), name.slice(at + 1))).toBe(id) }
  })
})

describe('damaged files end in a clear error or a warning', () => {
  // Every attempt reads the whole file several times, so the larger samples get fewer rounds.
  const quick = { rounds: 60 }
  it('databases', () => {
    expect(damageReport(bytes => databaseView(bytes), sample('kanal.db'), quick)).toEqual([])
    expect(damageReport(bytes => recoverRows(openDatabase(bytes)), sample('dropped.db'), quick)).toEqual([])
    expect(damageReport(bytes => { const state = open(['a.db', bytes]); run(state, 'sqlite.schema', { ref: 'EV-001' }) }, sample('cli-utf16be.db'), quick)).toEqual([])
    const index = resolve(open('ios-backup.zip').vfs, 'EV-001:/00000000-DEMO/Manifest.db').bytes()
    for (const [name, bytes] of [['history.db', sample('history.db')], ['sms.db', sample('sms.db')], ['Manifest.db', index], ['mmssms.db', sample('mmssms.db')]]) expect(damageReport(data => { apps.readers.sqlite(data); apps.readers['sqlite-recovered'](data) }, bytes, quick), name).toEqual([])
  })
  it('logs', () => {
    const main = openDatabase(sample('kanal.db')), before = openDatabase(sample('kanal-hot.db'))
    expect(damageReport(bytes => { apps.readers['sqlite-wal'](bytes); recoverRows(main, parseLog(bytes, main.pageSize)); dumpQuietly(applyLog(main, parseLog(bytes, main.pageSize))) }, sample('kanal.db-wal'), quick)).toEqual([])
    expect(damageReport(bytes => { apps.readers['sqlite-journal'](bytes); dumpQuietly(applyLog(before, parseLog(bytes, before.pageSize))) }, sample('kanal-hot.db-journal'), quick)).toEqual([])
  })
  it('a damaged log never hides the database beside it', () => {
    const beside = (main, log) => { const { vfs } = open(['kanal.db', main], ['kanal.db-wal', log]); return [records(vfs, 'EV-001'), records(vfs, 'EV-001', { type: 'sqlite-recovered' })] }
    const checked = log => { let view; try { [view] = beside(sample('kanal.db'), log) } catch (error) { throw new Error(`no rows because of the log: ${error.message}`, { cause: error }) } if (view.info.Rows !== 73) throw new Error(`${view.info.Rows} rows`) }
    expect(damageReport(checked, sample('kanal.db-wal'), { rounds: 40 })).toEqual([])
    expect(damageReport(main => beside(main, sample('kanal.db-wal')), sample('kanal.db'), { rounds: 40 })).toEqual([])
  })
  const dumpQuietly = db => { const problems = []; for (const table of tablesOf(readSchema(db, problems))) if (table.columns) eachRow(db, table, () => {}, { problems }) }
  it('property lists', () => {
    for (const name of ['settings.plist', 'settings-binary.plist', 'archive.plist', 'archive-foundation.plist']) expect(damageReport(bytes => { plistView(bytes); jsonOf(readPlist(bytes).root) }, sample(name)), name).toEqual([])
    expect(damageReport(bytes => apps.readers['android-prefs'](bytes), sample('prefs.xml'))).toEqual([])
  })
  it('backups', () => {
    expect(damageReport(bytes => { for (const entry of apps.openers['android-backup'](bytes).entries) entry.read?.() }, sample('kanal.ab'))).toEqual([])
    expect(damageReport(bytes => { for (const entry of apps.openers['ios-backup'](bytes).entries) entry.read?.() }, sample('ios-backup.zip'), quick)).toEqual([])
  })
})

/**
 * SQLite 3 database files, read from the published file format (sqlite.org/fileformat2.html) without an SQLite library, so
 * free space, old pages and damaged parts that a library hides stay reachable.
 *
 * A database is a set of numbered pages. `openDatabase` gives one state of it: the main file, or the main file covered by
 * newer pages from a write-ahead log or older pages from a rollback journal (apps-sqlite-logs.js).
 *
 * Not decoded: virtual tables (their shadow tables are ordinary tables), virtual generated columns (SQLite computes them,
 * they are not stored), index contents, and encrypted databases.
 */
import { FormatError, be16, be32, be64, bef64, hex, isAscii, need, slice, u8 } from '../bytes.js'
import { parseTable } from './apps-sqlite-sql.js'

export const isSqlite = b => isAscii(b, 0, 'SQLite format 3\0')
export const ENCODINGS = { 0: 'UTF-8', 1: 'UTF-8', 2: 'UTF-16le', 3: 'UTF-16be' }
const DECODERS = Object.fromEntries(Object.entries(ENCODINGS).map(([id, name]) => [id, new TextDecoder(name.toLowerCase(), { ignoreBOM: true })]))
const STRICT = Object.fromEntries(Object.entries(ENCODINGS).map(([id, name]) => [id, new TextDecoder(name.toLowerCase(), { ignoreBOM: true, fatal: true })]))
const MAX_DEPTH = 20, MAX_PROBLEMS = 12

/** A Number when that is exact, otherwise the BigInt. */
export const exact = value => value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value

/** Big-endian base-128 integer of one to nine bytes, as `[value, next offset]`. */
export function varint(b, at) {
  let value = 0
  for (let i = 0; i < 7; i++) {
    const byte = u8(b, at + i)
    value = value * 128 + (byte & 127)
    if (byte < 128) return [value, at + i + 1]
  }
  const eighth = u8(b, at + 7), big = (BigInt(value) << 7n) | BigInt(eighth & 127)
  if (eighth < 128) return [exact(big), at + 8]
  return [exact(BigInt.asIntN(64, (big << 8n) | BigInt(u8(b, at + 8)))), at + 9]
}
export const varintLength = value => { let size = 1; for (let rest = value; rest > 127 && size < 9; rest = Math.floor(rest / 128)) size++; return size }

const INTEGER_BYTES = [0, 1, 2, 3, 4, 6, 8]
export const serialSize = type => type < 7 ? INTEGER_BYTES[type] : type === 7 ? 8 : type < 12 ? 0 : Math.floor((type - 12) / 2)
export const serialClass = type => type === 0 ? 'null' : type < 7 || type === 8 || type === 9 ? 'integer' : type === 7 ? 'real' : type < 12 ? 'reserved' : type % 2 ? 'text' : 'blob'

function signed(b, at, size) {
  need(b, at, size)
  if (size === 8) return exact(BigInt.asIntN(64, be64(b, at)))
  let value = b[at] > 127 ? b[at] - 256 : b[at]
  for (let i = 1; i < size; i++) value = value * 256 + b[at + i]
  return value
}
export function decodeText(bytes, encoding, strict = false) { return (strict ? STRICT : DECODERS)[encoding].decode(bytes) }

/** One stored value: null, Number, BigInt beyond 2^53, text, or bytes. */
export function readValue(b, at, type, encoding) {
  if (type === 0) return null
  if (type === 8) return 0
  if (type === 9) return 1
  if (type === 7) { const value = bef64(b, at); return Number.isNaN(value) ? null : value }
  if (type < 7) return signed(b, at, INTEGER_BYTES[type])
  if (type < 12) throw new FormatError(`SQLite serial type ${type} is reserved`)
  const data = slice(b, at, serialSize(type), 'SQLite value')
  return type % 2 ? decodeText(data, encoding) : data
}

/**
 * A record: header length, one serial type per column, then the values. `available` is the number of payload bytes that
 * could be read; columns behind it are reported in `lost` instead of being guessed.
 */
function decodeRecord(payload, encoding, available = payload.length) {
  const [headerSize, first] = varint(payload, 0)
  if (headerSize < first || headerSize > payload.length) throw new FormatError('SQLite record header is damaged')
  const types = [], values = [], offsets = [], lost = []
  let at = first
  while (at < headerSize) { const [type, next] = varint(payload, at); if (typeof type !== 'number') throw new FormatError('SQLite serial type is out of range'); types.push(type); at = next }
  if (at !== headerSize) throw new FormatError('SQLite record header is damaged')
  for (const [index, type] of types.entries()) {
    const size = serialSize(type)
    offsets.push(at)
    if (at + size > available) { lost.push(index); values.push(null) } else values.push(readValue(payload, at, type, encoding))
    at += size
  }
  return { types, values, offsets, lost, headerSize, size: at }
}

function readHeader(b) {
  if (!isSqlite(b)) throw new FormatError('Not an SQLite 3 database')
  need(b, 0, 100, 'SQLite header')
  const stored = be16(b, 16), pageSize = stored === 1 ? 65536 : stored, usable = pageSize - b[20], encoding = be32(b, 56)
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0 || usable < 480) throw new FormatError(`SQLite page size ${stored} with ${b[20]} reserved bytes is not valid`)
  if (encoding > 3) throw new FormatError(`SQLite text encoding ${encoding} is not known`)
  return {
    pageSize, reserved: b[20], usable, writeVersion: b[18], readVersion: b[19], changeCounter: be32(b, 24), pages: be32(b, 28), freelistTrunk: be32(b, 32), freelistCount: be32(b, 36),
    schemaCookie: be32(b, 40), schemaFormat: be32(b, 44), largestRoot: be32(b, 52), encoding, userVersion: be32(b, 60) | 0, incrementalVacuum: be32(b, 64), applicationId: be32(b, 68), validFor: be32(b, 92), libraryVersion: be32(b, 96),
  }
}
export const versionText = number => number ? `${Math.floor(number / 1000000)}.${Math.floor(number / 1000) % 1000}.${number % 1000}` : 'not recorded'

/**
 * One state of a database. `cover` maps page numbers to `{ data, from, offset }` from a log; `pages` is the page count the
 * log states. `origin(page)` says which file holds a page and where, for hex views.
 */
export function openDatabase(b, { cover = null, pages = null } = {}) {
  const header = readHeader(cover?.get(1)?.data ?? b), { pageSize, usable, encoding } = header, warnings = []
  const inFile = Math.floor(b.length / pageSize)
  // The stored count is only valid when the last writer kept both counters in step; older libraries did not.
  let count = pages ?? (header.pages && header.changeCounter === header.validFor ? header.pages : inFile)
  if (!cover && count > inFile) { warnings.push(`The header counts ${count} pages, but the file holds only ${inFile}: it is cut short`); count = Math.max(inFile, 1) }
  return {
    bytes: b, header, pageSize, usable, encoding, count, warnings, cover,
    page(number) {
      if (!Number.isInteger(number) || number < 1 || number > count) throw new FormatError(`SQLite page ${number} is outside the database (${count} pages)`)
      return cover?.get(number)?.data ?? slice(b, (number - 1) * pageSize, pageSize, `SQLite page ${number}`)
    },
    origin: number => cover?.get(number) ?? { from: 'main', offset: (number - 1) * pageSize },
  }
}

export const PAGE_KINDS = { 2: 'index interior', 5: 'table interior', 10: 'index leaf', 13: 'table leaf' }
/** B-tree page header and cell offsets, or null when the page is not a b-tree page. Page 1 starts after the file header. */
export function btreePage(data, number, usable) {
  const at = number === 1 ? 100 : 0, type = data[at]
  if (!PAGE_KINDS[type]) return null
  const leaf = type >= 10, start = at + (leaf ? 8 : 12), count = be16(data, at + 3), content = be16(data, at + 5) || 65536, gap = start + count * 2
  if (gap > usable || content > usable || (count && content < gap)) throw new FormatError(`SQLite page ${number} has a damaged b-tree header`)
  return { number, data, type, leaf, start, gap, content, firstFree: be16(data, at + 1), fragmented: data[at + 7], right: leaf ? 0 : be32(data, at + 8), cells: Array.from({ length: count }, (_, i) => be16(data, start + i * 2)) }
}

/** Bytes of a payload kept inside the page; the rest continues on overflow pages. */
export function localPayload(size, usable, table) {
  const most = table ? usable - 35 : Math.floor(((usable - 12) * 64) / 255) - 23
  if (size <= most) return size
  const least = Math.floor(((usable - 12) * 32) / 255) - 23, spill = least + ((size - least) % (usable - 4))
  return spill <= most ? spill : least
}

/** Payload bytes with the place of every part. `missing` counts bytes an incomplete overflow chain could not supply. */
export function readPayload(db, number, data, at, size, table, reusable = null) {
  if (typeof size !== 'number' || size > db.count * db.pageSize) throw new FormatError(`SQLite cell on page ${number} claims ${size} bytes, more than the database holds`)
  const local = localPayload(size, db.usable, table), parts = [{ page: number, offset: at, length: local }]
  need(data, at, local, `SQLite cell on page ${number}`)
  if (local === size) return { bytes: data.subarray(at, at + size), parts, missing: 0 }
  const out = new Uint8Array(size), seen = new Set()
  out.set(data.subarray(at, at + local))
  let done = local, next = be32(data, at + local)
  while (next && done < size) {
    if (seen.has(next)) throw new FormatError(`SQLite overflow chain loops at page ${next}`)
    seen.add(next)
    // A freed chain may point to a page that holds something else by now; its bytes are not part of this record.
    if (reusable && !reusable(next)) break
    let page
    try { page = db.page(next) } catch (error) { if (reusable) break; throw error }
    const take = Math.min(size - done, db.usable - 4)
    out.set(page.subarray(4, 4 + take), done); parts.push({ page: next, offset: 4, length: take })
    done += take; next = be32(page, 0)
  }
  if (done < size && !reusable) throw new FormatError(`SQLite overflow chain of a cell on page ${number} ends ${size - done} bytes early`)
  return { bytes: out, parts, missing: size - done }
}

/** `{ at, child, rowid, size, body, payload }`; `body` is the offset of the payload inside the page. */
function readCell(db, page, at) {
  let cursor = at, child = null, size = 0, rowid = null
  if (!page.leaf) { child = be32(page.data, at); cursor += 4 }
  if (page.type === 5) { [rowid, cursor] = varint(page.data, cursor); return { at, child, rowid, size, body: cursor, length: cursor - at, payload: null } }
  [size, cursor] = varint(page.data, cursor)
  if (page.type === 13) [rowid, cursor] = varint(page.data, cursor)
  const payload = readPayload(db, page.number, page.data, cursor, size, page.type === 13), local = payload.parts[0].length
  return { at, child, rowid, size, body: cursor, length: Math.max(4, cursor - at + local + (local < size ? 4 : 0)), payload }
}

/**
 * Visits the cells of a b-tree in key order; `visit(cell, page)` may return false to stop. With `problems` a damaged part
 * is reported and skipped, without it the first problem is thrown. Every page is entered once, so loops end.
 */
function walkTree(db, root, visit, { problems = null, onPage = null, cells = true } = {}) {
  const seen = new Set()
  let live = true
  const guard = run => { try { run() } catch (error) { if (!(error instanceof FormatError) || !problems) throw error; if (problems.length < MAX_PROBLEMS) problems.push(error.message) } }
  const enter = (number, depth) => {
    if (seen.has(number) || depth > MAX_DEPTH) throw new FormatError(`SQLite page ${number} appears twice in one b-tree`)
    seen.add(number)
    const page = btreePage(db.page(number), number, db.usable)
    if (!page) throw new FormatError(`SQLite page ${number} is not a b-tree page`)
    onPage?.(page, depth)
    if (page.leaf && !cells) return
    for (const at of page.cells) {
      if (!live) return
      guard(() => {
        const cell = readCell(db, page, at)
        if (cell.child !== null) guard(() => enter(cell.child, depth + 1))
        if (live && cell.payload && cells && visit(cell, page) === false) live = false
      })
    }
    if (live && !page.leaf) guard(() => enter(page.right, depth + 1))
  }
  guard(() => enter(root, 0))
}

const SCHEMA_SQL = 'CREATE TABLE sqlite_schema(type TEXT, name TEXT, tbl_name TEXT, rootpage INTEGER, sql TEXT)'
/** Every object of the schema table. Tables get their columns; a table whose SQL cannot be read says so in `problem`. */
export function readSchema(db, problems = null) {
  const objects = [{ type: 'table', table: 'sqlite_schema', root: 1, sql: SCHEMA_SQL, ...parseTable(SCHEMA_SQL) }]
  walkTree(db, 1, cell => {
    const { values } = decodeRecord(cell.payload.bytes, db.encoding), [type, name, table, root, sql] = values
    if (typeof name !== 'string') return
    const item = { type, name, table, root: typeof root === 'number' ? root : 0, sql: typeof sql === 'string' ? sql : '' }
    if (type === 'table') {
      if (/^\s*CREATE\s+VIRTUAL\s/i.test(item.sql)) item.type = 'virtual'
      else { try { Object.assign(item, parseTable(item.sql), { name }) } catch (error) { item.columns = null; item.problem = error.message } }
    }
    objects.push(item)
  }, { problems })
  return objects
}
export const tablesOf = schema => schema.filter(item => item.type === 'table')

/** Column values of a cell in declaration order, as SQLite would return them. */
function toRow(db, table, cell) {
  const record = decodeRecord(cell.payload.bytes, db.encoding, cell.payload.bytes.length - cell.payload.missing), values = [], types = [], notes = []
  const columns = table.columns ?? record.values.map((_, index) => ({ name: `column ${index + 1}`, slot: index, affinity: 'blob' }))
  for (const [index, column] of columns.entries()) {
    let value = null, type = 'null'
    if (column.alias) { value = cell.rowid; type = 'integer' }
    else if (column.slot < 0) { type = 'computed'; notes.push(index) }
    else if (column.slot >= record.values.length) { if (column.default) ({ value, type } = column.default); notes.push(index) }
    else {
      value = record.values[column.slot]; type = serialClass(record.types[column.slot])
      // Whole numbers in REAL columns are stored as integers to save space; SQLite returns them as REAL.
      if (column.affinity === 'real' && type === 'integer') { value = Number(value); type = 'real' }
    }
    values.push(value); types.push(type)
  }
  return { rowid: cell.rowid, values, types, record, columns, unstored: notes, page: cell.page, at: cell.at, cell }
}

/** Visits the rows of an ordinary or WITHOUT ROWID table. */
export function eachRow(db, table, visit, { problems = null } = {}) {
  if (!table.root) return
  walkTree(db, table.root, (cell, page) => {
    if (table.withoutRowid ? page.type !== 10 && page.type !== 2 : page.type !== 13) throw new FormatError(`SQLite page ${page.number} of table ${table.name} has the wrong type`)
    cell.page = page.number
    return visit(toRow(db, table, cell))
  }, { problems })
}
/** Row count from the page headers alone. Index trees also keep rows on interior pages. */
export function countRows(db, table, problems = null) {
  let total = 0, pages = 0
  if (table.root) walkTree(db, table.root, () => true, { problems, cells: false, onPage: page => { pages++; if (table.withoutRowid || page.type === 13) total += page.cells.length } })
  return { rows: total, pages }
}

/** Pages on the freelist: trunk pages (their first bytes are reused for the list) and leaf pages (content untouched). */
export function readFreelist(db, problems = null) {
  const trunks = [], leaves = [], seen = new Set()
  let next = db.header.freelistTrunk
  try {
    while (next) {
      if (seen.has(next)) throw new FormatError(`SQLite freelist loops at page ${next}`)
      seen.add(next)
      const data = db.page(next), count = be32(data, 4)
      if (count > db.usable / 4 - 2) throw new FormatError(`SQLite freelist page ${next} is damaged`)
      trunks.push({ page: next, used: 8 + count * 4 })
      for (let i = 0; i < count; i++) { const leaf = be32(data, 8 + i * 4); if (leaf > 1 && leaf <= db.count && !seen.has(leaf)) { seen.add(leaf); leaves.push(leaf) } }
      next = be32(data, 0)
    }
  } catch (error) { if (!(error instanceof FormatError) || !problems) throw error; problems.push(error.message) }
  return { trunks, leaves, pages: seen }
}

/** What each page is used for: `{ use, owner }` by page number. Pages without an entry belong to nothing. */
export function mapPages(db, schema, problems = null) {
  const map = new Map(), { trunks, leaves } = readFreelist(db, problems)
  for (const item of schema) {
    if (!item.root) continue
    walkTree(db, item.root, cell => { for (const part of cell.payload.parts.slice(1)) map.set(part.page, { use: 'overflow', owner: item }) }, { problems, onPage: page => map.set(page.number, { use: PAGE_KINDS[page.type], owner: item }) })
  }
  for (const { page } of trunks) map.set(page, { use: 'freelist trunk', owner: null })
  for (const page of leaves) map.set(page, { use: 'freelist leaf', owner: null })
  // Pointer-map pages exist only in auto-vacuum databases: page 2, and then one after every group they describe.
  for (let number = 2; number <= db.count && db.header.largestRoot > 0; number += Math.floor(db.usable / 5) + 1) map.set(number, { use: 'pointer map', owner: null })
  return map
}

// -- ids and display values ---------------------------------------------------------------------------------------------
/** `%`, `#`, `/`, `:` and `@` have a meaning in references, so names and keys inside an id are percent-encoded. */
export const idPart = value => String(value).replace(/[%#/:@\p{Cc}]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
/** `table/rowid`; a WITHOUT ROWID table has no rowid, so its primary key takes that place, joined with commas. */
export function rowKey(table, row) {
  if (!table.withoutRowid) return String(row.rowid)
  return table.primaryKey.map(index => { const value = row.values[index]; return idPart(value instanceof Uint8Array ? `x'${hex(value)}'` : value === null ? 'NULL' : String(value)).replaceAll(',', '%2C') }).join(',')
}
export const rowId = (table, row) => `${idPart(table.name)}/${rowKey(table, row)}`

const BLOB_SHOWN = 48
/** A value for a result: null, a safe Number, or text. Integers beyond 2^53 become exact decimal text; REAL keeps its point. */
export function plain(value, type) {
  if (value === null || value === undefined) return null
  if (value instanceof Uint8Array) return `x'${hex(value.subarray(0, BLOB_SHOWN))}${value.length > BLOB_SHOWN ? '…' : ''}'`
  if (typeof value === 'bigint') return value.toString()
  if (type === 'real' && Number.isInteger(value) && Math.abs(value) < 1e15) return value.toFixed(1)
  return type === 'real' && !Number.isFinite(value) ? String(value) : value
}
export const cellsOf = row => Object.fromEntries(row.columns.flatMap((column, index) => row.types[index] === 'computed' ? [] : [[column.name, plain(row.values[index], row.types[index])]]))

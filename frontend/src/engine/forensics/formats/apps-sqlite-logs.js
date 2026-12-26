/**
 * SQLite's two kinds of log. A write-ahead log (`-wal`) holds NEWER page versions than the main file, a rollback journal
 * (`-journal`) holds OLDER ones. Both are read record by record, including records that SQLite itself would ignore: they
 * are often the only place where an earlier state of a row survives.
 */
import { FormatError, be32, equal, isZero } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { cellsOf, eachRow, openDatabase, readSchema, rowId, rowKey, tablesOf } from './apps-sqlite.js'

const WAL_MAGIC = [0x377f0682, 0x377f0683], JOURNAL_MAGIC = [0xd9d505f9, 0x20a163d7]
export const isWal = b => b.length >= 32 && WAL_MAGIC.includes(be32(b, 0))
export const isJournal = b => b.length >= 28 && be32(b, 0) === JOURNAL_MAGIC[0] && be32(b, 4) === JOURNAL_MAGIC[1]
const goodPageSize = size => size >= 512 && size <= 65536 && (size & (size - 1)) === 0

/** The WAL checksum: two running 32-bit sums over pairs of words, in the byte order the magic number names. */
function sums(b, from, to, big, [s0, s1]) {
  for (let at = from; at < to; at += 8) {
    const x = big ? (b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3] : (b[at + 3] << 24) | (b[at + 2] << 16) | (b[at + 1] << 8) | b[at]
    const y = big ? (b[at + 4] << 24) | (b[at + 5] << 16) | (b[at + 6] << 8) | b[at + 7] : (b[at + 7] << 24) | (b[at + 6] << 16) | (b[at + 5] << 8) | b[at + 4]
    s0 = (s0 + x + s1) >>> 0; s1 = (s1 + y + s0) >>> 0
  }
  return [s0, s1]
}
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const NOTHING_LOGGED = 'The log holds no pages, so nothing is missing from the main file'

/**
 * Frames of a write-ahead log in file order. `state`:
 * - `committed`: SQLite applies it when it opens the database (salt and checksum fit, and a commit follows);
 * - `uncommitted`: valid, but no commit frame follows, so SQLite ignores it;
 * - `stale`: the salts are from before the log was last restarted. The content is older and already superseded;
 * - `damaged`: the checksum does not fit, or the frame comes after such a break. SQLite stops at the first one.
 * `checksum` is null for the first stale frame: the frame its checksum builds on has been overwritten.
 */
export function parseWal(b) {
  if (!isWal(b)) throw new FormatError('Not an SQLite write-ahead log')
  const big = be32(b, 0) === WAL_MAGIC[1], pageSize = be32(b, 8), salt = [be32(b, 16), be32(b, 20)], warnings = [], frames = []
  if (!goodPageSize(pageSize)) throw new FormatError(`The write-ahead log states a page size of ${pageSize}, which is not valid`)
  let running = sums(b, 0, 24, big, [0, 0]), chain = same(running, [be32(b, 24), be32(b, 28)]), previous = null
  const headerOk = chain, step = 24 + pageSize
  if (!headerOk) warnings.push('The checksum of the log header does not fit: SQLite ignores the whole log')
  for (let at = 32, index = 1; at + step <= b.length; at += step, index++) {
    if (index > LIMITS.frames) { warnings.push(`Only the first ${LIMITS.frames} frames were read`); break }
    const frame = { index, offset: at, page: be32(b, at), commit: be32(b, at + 4), salt: [be32(b, at + 8), be32(b, at + 12)], stored: [be32(b, at + 16), be32(b, at + 20)], data: b.subarray(at + 24, at + step) }
    const verify = seed => { const result = sums(b, at + 24, at + step, big, sums(b, at, at + 8, big, seed)); return same(result, frame.stored) ? result : null }
    if (same(frame.salt, salt)) {
      const result = chain && frame.page > 0 ? verify(running) : null
      if (result) running = result
      else chain = false
      frame.checksum = Boolean(result); frame.state = result ? 'committed' : 'damaged'
    } else {
      chain = false
      frame.state = 'stale'
      frame.checksum = previous?.state === 'stale' && same(previous.salt, frame.salt) ? Boolean(verify(previous.stored)) : null
    }
    frames.push(frame); previous = frame
  }
  const commits = frames.filter(frame => frame.state === 'committed' && frame.commit > 0).map((frame, index) => ({ number: index + 1, frame: frame.index, pages: frame.commit })), last = commits.at(-1)?.frame ?? 0
  const latest = new Map()
  for (const frame of frames) {
    if (frame.state === 'committed' && frame.index > last) frame.state = 'uncommitted'
    if (frame.state === 'committed') { frame.commitNumber = commits.find(commit => commit.frame >= frame.index).number; latest.set(frame.page, frame) }
  }
  for (const frame of frames) frame.current = latest.get(frame.page) === frame
  if (!frames.length) warnings.push(NOTHING_LOGGED)
  const rest = (b.length - 32) % step
  if (rest && frames.length < LIMITS.frames) warnings.push(`The last ${rest} bytes are not a complete frame`)
  return { kind: 'wal', byteOrder: big ? 'big-endian' : 'little-endian', version: be32(b, 4), pageSize, sequence: be32(b, 12), salt, headerOk, frames, commits, warnings }
}

const journalSum = (data, seed) => { let sum = seed; for (let at = data.length - 200; at > 0; at -= 200) sum = (sum + data[at]) >>> 0; return sum }

/**
 * Original page images of a rollback journal. `hot` means the header is valid: the transaction was not finished, and
 * SQLite would undo it on the next open. With a header of zeros (`journal_mode=PERSIST`) the transaction ended normally
 * and the journal still shows the pages as they were before it; `pageSize` then has to come from the database.
 */
function parseJournal(b, pageSize = null) {
  const records = [], warnings = [], hot = isJournal(b)
  let size = pageSize, sector = 512, initial = null
  const segment = (at, limit, nonce) => {
    for (let count = 0; count < limit && at + size + 8 <= b.length; count++, at += size + 8) {
      if (records.length >= LIMITS.frames) { warnings.push(`Only the first ${LIMITS.frames} page images were read`); return at }
      const page = be32(b, at), data = b.subarray(at + 4, at + 4 + size), stored = be32(b, at + 4 + size)
      if (page === 0) return at
      records.push({ index: records.length + 1, offset: at + 4, page, data, stored, checksum: nonce === null ? null : journalSum(data, nonce) === stored })
    }
    return at
  }
  if (hot) {
    for (let at = 0; at + 28 <= b.length && isJournal(b.subarray(at));) {
      const count = be32(b, at + 8), nonce = be32(b, at + 12)
      if (at === 0) { initial = be32(b, 16); sector = be32(b, 20); size = be32(b, 24) }
      if (!goodPageSize(size) || sector < 32 || sector > 65536) throw new FormatError('The rollback journal header is damaged')
      const end = segment(at + sector, count === 0xffffffff ? Infinity : count, nonce)
      if (end <= at || !records.length) break
      at = Math.ceil(end / sector) * sector
    }
  } else {
    if (b.length < 28 || !isZero(b.subarray(0, 28))) throw new FormatError('Not an SQLite rollback journal')
    if (!goodPageSize(size ?? 0)) throw new FormatError('This journal header is empty; its page size has to come from the database')
    // The checksum seed went with the header. It is the same for every record, which is how the sector size is found.
    for (sector of [512, 1024, 2048, 4096, 8192]) {
      records.length = 0
      segment(sector, Infinity, null)
      const seeds = records.map(record => (record.stored - journalSum(record.data, 0)) >>> 0), agree = seeds.findIndex(seed => seed !== seeds[0])
      if (agree > 0) records.length = agree
      if (records.length && (records.length > 1 || sector === 512) && agree !== 1) break
    }
    if (!records.length) warnings.push('The journal holds no page images')
  }
  for (const record of records) if (record.checksum === false) warnings.push(`Page image ${record.index} fails its checksum`)
  return { kind: 'journal', hot, pageSize: size, sectorSize: sector, initialPages: initial, frames: records, warnings }
}
/**
 * Reads the log of a database with this page size. SQLite often leaves an empty log file behind; without a header only its
 * name tells which kind it is.
 */
export function parseLog(b, pageSize, name = '') {
  if (!b.length) return { kind: /-journal$/i.test(name) ? 'journal' : 'wal', hot: false, pageSize, frames: [], commits: [], warnings: [NOTHING_LOGGED] }
  return isWal(b) || /-wal$/i.test(name) ? parseWal(b) : parseJournal(b, pageSize)
}

/** The database as it is with a log applied. `upTo` limits a WAL to its first commits; 0 gives the main file. */
export function applyLog(main, log, upTo = Infinity) {
  if (log.pageSize !== main.pageSize) throw new FormatError(`The log has ${log.pageSize}-byte pages and the database ${main.pageSize}-byte pages: they do not belong together`)
  const cover = new Map()
  if (log.kind === 'journal') {
    // The first image of a page is the original; SQLite never journals a page twice in one transaction.
    for (const record of log.frames) if (record.checksum !== false && !cover.has(record.page)) cover.set(record.page, { data: record.data, from: 'journal', frame: record.index, offset: record.offset })
    return cover.size ? openDatabase(main.bytes, { cover, pages: log.initialPages || main.count }) : main
  }
  const commit = log.commits.filter(item => item.number <= upTo).at(-1)
  if (!commit) return main
  for (const frame of log.frames) if (frame.state === 'committed' && frame.index <= commit.frame) cover.set(frame.page, { data: frame.data, from: 'wal', frame: frame.index, offset: frame.offset + 24 })
  return openDatabase(main.bytes, { cover, pages: commit.pages })
}

/** Rows of every table by key, with the stored bytes for comparison. `limit` bounds the number of rows held. */
export function rowIndex(db, schema, { problems = null, limit = Infinity, only = null } = {}) {
  const index = new Map()
  let left = limit
  for (const table of tablesOf(schema)) {
    if (only && !only(table)) continue
    const rows = new Map()
    eachRow(db, table, row => { if (left-- <= 0) return false; rows.set(rowKey(table, row), row) }, { problems })
    index.set(table.name, { table, rows })
  }
  return { tables: index, full: left >= 0 }
}

/** Differences between two states, oldest first: `{ table, id, change, before, after, columns }`. */
export function compareStates(before, after, { problems = null, limit = LIMITS.records } = {}) {
  const changes = [], left = rowIndex(before, readSchema(before, problems), { problems, limit: LIMITS.records * 5 }), right = rowIndex(after, readSchema(after, problems), { problems, limit: LIMITS.records * 5 })
  for (const name of new Set([...left.tables.keys(), ...right.tables.keys()])) {
    const a = left.tables.get(name), b = right.tables.get(name), keys = new Set([...(a?.rows.keys() ?? []), ...(b?.rows.keys() ?? [])])
    for (const key of keys) {
      const old = a?.rows.get(key), now = b?.rows.get(key)
      if (old && now && equal(old.cell.payload.bytes, now.cell.payload.bytes)) continue
      if (changes.length >= limit) return { changes, truncated: true }
      const was = old ? cellsOf(old) : null, is = now ? cellsOf(now) : null
      changes.push({ table: name, id: rowId((b ?? a).table, now ?? old), rowid: (now ?? old).rowid === null ? null : String((now ?? old).rowid), change: !old ? 'added' : !now ? 'deleted' : 'changed', before: was, after: is, columns: old && now ? Object.keys(is).filter(column => was[column] !== is[column]) : [], page: now?.page ?? null })
    }
  }
  return { changes, truncated: !left.full || !right.full }
}

export const looksLikeLogName = (name, base) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(wal|journal)$`, 'i').exec(name)?.[1].toLowerCase() ?? null

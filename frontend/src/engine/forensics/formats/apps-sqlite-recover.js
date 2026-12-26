/**
 * Candidate rows from space that SQLite no longer uses: free blocks and the unallocated gap of b-tree pages, freelist and
 * orphaned pages, and page versions in a log that newer versions replaced.
 *
 * Deleting a row does not erase it, but it damages it: when a cell becomes a free block, its first four bytes are
 * overwritten. They held the payload length, the rowid, the header length and sometimes the first serial type. What is
 * left is matched against the table layouts of the schema, so a table name here is a reading of the bytes, not a record of
 * them. Old copies of rows that still exist are left out and counted, because balancing a b-tree leaves many of them.
 *
 * Not recovered: index entries, rows whose header is gone, and overflow content on pages that were used again.
 */
import { FormatError, be16, equal, hex, isZero, latin1 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { btreePage, cellsOf, decodeText, rowId, localPayload, mapPages, readFreelist, readPayload, readSchema, readValue, rowKey, serialClass, serialSize, tablesOf, varint, varintLength } from './apps-sqlite.js'
import { applyLog, rowIndex } from './apps-sqlite-logs.js'
import { parseTable } from './apps-sqlite-sql.js'

const SCAN_BYTES = 16 * 1024 * 1024
export const CAVEAT = 'These rows were carved from space that SQLite no longer uses. Table, columns and completeness are the best reading of the remaining bytes and can be wrong. A recovered row shows that its content was once stored in this database. It does not show who removed it, when, or whether it was deleted or only replaced by a newer version.'

// -- scanning helpers: no exceptions, because most positions are not a cell --------------------------------------------
let next = 0
/**
 * Varint of up to seven bytes, or -1; the offset after it is left in `next`. SQLite writes the shortest form, so a first
 * byte without any value bits (0x80) means that the varint starts later. Only nine-byte varints can begin like that.
 */
function peek(data, at, end) {
  if (data[at] === 0x80) return -1
  let value = 0
  for (let i = 0; i < 7; i++) {
    if (at + i >= end) return -1
    const byte = data[at + i]
    value = value * 128 + (byte & 127)
    if (byte < 128) { next = at + i + 1; return value }
  }
  return -1
}
function varintBytes(data, at, end) {
  for (let i = 0; i < 9; i++) { if (at + i >= end) return 0; if (data[at + i] < 128 || i === 8) return data[at] === 0x80 && i < 8 ? 0 : i + 1 }
  return 0
}

/** Serial types from `at` up to `stop`, or exactly `count` of them when `stop` is null. */
function readTypes(data, at, stop, end, count = Infinity) {
  const types = []
  let cursor = at
  while (types.length < count && (stop === null || cursor < stop)) {
    const type = peek(data, cursor, stop ?? end)
    if (type < 0 || type === 10 || type === 11 || types.length > 2000) return null
    types.push(type); cursor = next
  }
  return { types, end: cursor, bytes: types.reduce((sum, type) => sum + serialSize(type), 0) }
}

/** A cell whose own lengths agree: payload length = header length + size of every value. */
function intactAt(data, at, end, hasRowid, usable) {
  const size = peek(data, at, end)
  if (size < 2) return null
  let head = next
  const rowidAt = head
  if (hasRowid) { const length = varintBytes(data, head, end); if (!length) return null; head += length }
  const headerSize = peek(data, head, end)
  if (headerSize < 2 || headerSize > size || head + headerSize > end) return null
  const found = readTypes(data, next, head + headerSize, end)
  if (!found || found.end !== head + headerSize || headerSize + found.bytes !== size) return null
  const local = localPayload(size, usable, hasRowid), length = head - at + local + (local < size ? 4 : 0)
  return { at, size, rowidAt, head, headerSize, types: found.types, length: Math.max(4, length), local }
}

// -- table layouts -----------------------------------------------------------------------------------------------------
const USUAL = { integer: ['integer', 'real'], real: ['real', 'integer'], numeric: ['integer', 'real', 'text'], text: ['text'], blob: ['integer', 'real', 'text', 'blob'] }
/** What the records of a table look like: stored columns in record order and the storage classes its live rows use. */
function layoutOf(table, rows = null, dropped = false) {
  const stored = table.columns.map((column, index) => ({ ...column, index })).filter(column => column.slot >= 0).sort((a, b) => a.slot - b.slot)
  const columns = stored.map(column => ({ name: column.name, alias: column.alias, notNull: column.notNull || (table.withoutRowid && column.primaryKey), seen: new Set(), usual: new Set(USUAL[column.affinity]) }))
  let shortest = columns.length, sampled = 0
  for (const row of rows?.values() ?? []) {
    if (sampled++ > 400) break
    shortest = Math.min(shortest, row.record.types.length)
    row.record.types.forEach((type, slot) => columns[slot]?.seen.add(serialClass(type)))
  }
  return { table, name: table.name, dropped, hasRowid: !table.withoutRowid, columns, shortest, stored }
}
/** Score of a list of serial types against a layout, or -1 when a type cannot occur there. Null types are unknown. */
function fit(types, layout) {
  if (types.length > layout.columns.length || types.length < layout.shortest) return -1
  let score = types.length === layout.columns.length ? 2 : 0
  for (const [slot, type] of types.entries()) {
    const column = layout.columns[slot]
    if (type === null) continue
    const kind = serialClass(type)
    if (column.alias) { if (kind !== 'null') return -1; score += 2 } else if (kind === 'null') { if (column.notNull) return -1; if (column.seen.has('null')) score++ } else {
      if (!column.usual.has(kind) && !column.seen.has(kind)) return -1
      if (column.seen.has(kind)) score += 2
    }
  }
  return score
}
/** Internal tables have so little structure that they would match almost anything on another table's page. */
const allowed = (layout, owner) => !owner || layout.name === owner.name || !/^sqlite_/.test(layout.name)
function choose(types, layouts, owner, hasRowid) {
  const scored = layouts.filter(layout => layout.hasRowid === hasRowid && allowed(layout, owner)).map(layout => ({ layout, score: fit(types, layout) })).filter(item => item.score >= 0)
  const own = scored.find(item => item.layout.table === owner || (owner && item.layout.name === owner.name && !item.layout.dropped))
  if (own) return { layout: own.layout, basis: 'page', others: [] }
  scored.sort((a, b) => b.score - a.score)
  const best = scored[0]
  if (!best) return null
  const names = [...new Set(scored.filter(item => item.score === best.score && item.layout.name !== best.layout.name).map(item => item.layout.name))]
  return { layout: best.layout, basis: names.length ? 'several' : 'layout', others: names }
}

// -- values --------------------------------------------------------------------------------------------------------------
/** Text of a carved column has to decode and must not be mostly control characters. */
function readable(value) {
  let odd = 0
  for (let i = 0; i < value.length; i++) { const code = value.charCodeAt(i); if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) odd++ }
  return odd * 20 <= value.length
}
/**
 * Values of one carved record. `available` limits the content that is still there. Null when a value cannot be right: a
 * misplaced boundary soon produces undecodable text or a REAL of absurd size.
 */
function readValues(data, contentAt, types, available, encoding) {
  const values = [], lost = []
  let at = contentAt, seen = 0
  for (const [slot, type] of types.entries()) {
    const size = type === null ? 0 : serialSize(type), start = at
    at += size
    if (type === null || at > available) { values.push(null); lost.push(slot); continue }
    let value
    if (type >= 13 && type % 2) {
      try { value = decodeText(data.subarray(start, at), encoding, true) } catch { return null }
      if (!readable(value)) return null
    } else value = readValue(data, start, type, encoding)
    if (type === 7 && value && (Math.abs(value) > 1e60 || Math.abs(value) < 1e-60)) return null
    values.push(value); seen += size
  }
  return { values, lost, seen }
}
/** Enough content to tell a row from a chance match of small numbers. */
const telling = (types, content) => content.seen >= 3 && types.some((type, slot) => type !== null && !content.lost.includes(slot) && (serialSize(type) >= 3 || type === 7))

/**
 * A cell that became a free block at `at`; `end` is the end of the bytes that can belong to it. `ending(offset)` rates how
 * well a cell can end there (0 = not at all), because with the first column's type lost only the end tells its length.
 * `spill(head, size)` follows the overflow chain of a long record.
 */
function rebuild(data, at, end, layout, encoding, usable, ending, spill) {
  const { columns, hasRowid } = layout, count = columns.length, from = at + 4
  let best = null
  const consider = (head, contentAt, types, size, inferred, spare) => {
    const lengthBytes = varintLength(size)
    if ((hasRowid ? lengthBytes > head - 1 || head - lengthBytes > 9 : lengthBytes !== head) || fit(types, layout) < 0) return
    const local = localPayload(size, usable, hasRowid), length = head + local + (local < size ? 4 : 0), cut = at + length > end
    const gap = types.some(type => type === null) ? spare : 0, headerSize = contentAt - at - head
    let content, chain = []
    if (local < size && !cut) {
      const payload = spill(at + head, size)
      content = payload && readValues(payload.bytes, headerSize, types, size - payload.missing, encoding)
      chain = payload?.parts.slice(1).map(part => part.page) ?? []
    } else content = readValues(data, contentAt + gap, types, Math.min(end, at + head + local), encoding)
    if (!content || content.lost.length === types.length) return
    let remains = gap ? remainder(data.subarray(contentAt, contentAt + gap), encoding) : null
    if (!telling(types, content) && !(remains?.length >= 4 && !cut)) return
    const score = fit(types, layout) * 2 + (cut ? -4 : ending(at + length)) - inferred.length - content.lost.length * 2
    if (remains && /^[ -~]*$/.test(latin1(data.subarray(contentAt + gap, at + length)))) {
      // The values behind the run read as text as well. More likely, the end of the row was overwritten and this is still
      // the run, so nothing is claimed about the other columns.
      remains = remainder(data.subarray(contentAt, at + length), encoding)
      content = { values: types.map(() => null), lost: types.map((_, slot) => slot), seen: 0 }
      if (remains.length < 6) return
    }
    if (!best || score > best.score) best = { at, length: Math.min(length, end - at), types, ...content, inferred, remains, chain, rowid: null, score, cut }
  }
  // A payload length and rowid of four bytes or more together leave the whole record header untouched.
  for (let head = 4; head <= (hasRowid ? 12 : 4); head++) {
    if (head > 5 && data[at + head - 2] < 128) break // Not the middle of a rowid any more.
    if (head > 4 && data[at + head - 1] > 127) continue
    const headerSize = peek(data, at + head, end), stop = at + head + headerSize
    if (headerSize < 2 || stop > end) continue
    const found = readTypes(data, next, stop, end)
    if (found && found.end === stop) consider(head, stop, found.types, headerSize + found.bytes, [], 0)
  }
  // Otherwise the header length is gone, and with it `lost` one-byte types or the first half of a two-byte type.
  for (const [head, lost, half] of hasRowid ? [[3, 0, 0], [2, 1, 0], [2, 1, 1]] : [[3, 0, 0], [2, 1, 0], [2, 1, 1], [1, 2, 0], [1, 2, 1], [1, 1, 0]]) {
    if (lost > count || from + half > end || (half && data[from] > 127)) continue
    const found = readTypes(data, from + half, null, end, count - lost)
    if (!found || found.types.length !== count - lost) continue
    const types = [...Array(lost).fill(null), ...found.types], known = found.end - at - head + found.bytes
    if (lost && columns[0].alias && !half) types[0] = 0
    if (fit(types, layout) < 0) continue
    const unknown = types.flatMap((type, slot) => type === null ? [slot] : [])
    if (!unknown.length) { consider(head, found.end, types, known, [], 0); continue }
    const onlyText = unknown.every(slot => columns[slot].usual.size === 1 && columns[slot].usual.has('text') && [...columns[slot].seen].every(kind => kind === 'text' || kind === 'null'))
    for (let spare = unknown.length - 1; found.end + spare + found.bytes <= end; spare++) {
      if (!ending(found.end + spare + found.bytes)) continue
      if (onlyText && spare && !isText(data.subarray(found.end, found.end + spare), encoding)) continue
      const guess = unknown.length === 1 ? inferType(columns[unknown[0]], spare, data.subarray(found.end, found.end + spare), encoding, half ? data[from] & 127 : null) : null
      if (guess !== null) consider(head, found.end, types.map(type => type ?? guess), known + spare, unknown, spare)
      else if (!half) consider(head, found.end, types, known + spare, [], spare)
    }
  }
  return best
}
function isText(bytes, encoding) { try { return readable(decodeText(bytes, encoding, true)) } catch { return false } }
/** What is left of columns whose boundary is lost: their text run together, or bytes. */
const remainder = (bytes, encoding) => !bytes.length ? null : isText(bytes, encoding) ? decodeText(bytes, encoding) : `x'${hex(bytes.subarray(0, 48))}${bytes.length > 48 ? '…' : ''}'`
/** The only serial type of `size` bytes this column can have, or null when that stays open. */
function inferType(column, size, bytes, encoding, half) {
  const may = kind => column.usual.has(kind) || column.seen.has(kind)
  if (size === 0) return column.alias || (!column.notNull && !may('integer') && !column.seen.has('text')) ? 0 : null
  const textType = 13 + size * 2
  if (may('text') && (half === null ? textType < 128 : (textType & 127) === half) && isText(bytes, encoding)) return textType
  if (half !== null) return may('blob') && ((textType - 1) & 127) === half ? textType - 1 : null
  if (may('integer') && [1, 2, 3, 4].includes(size)) return size
  if (size === 6 && may('integer')) return 5
  if (size === 8) return may('integer') && column.seen.has('integer') ? 6 : may('real') ? 7 : null
  return may('blob') && textType - 1 < 128 ? textType - 1 : null
}

// -- carving --------------------------------------------------------------------------------------------------------------
/** Collects raw candidates from page images. */
class Carver {
  constructor({ encoding, usable, layouts, readChain }) { Object.assign(this, { encoding, usable, layouts, readChain, found: [], budget: SCAN_BYTES, exhausted: false, indexPages: 0, free: 0, zero: 0 }) }

  /** Reads an intact cell when a table fits it. `strict` is for positions found by scanning instead of by a pointer. */
  take(image, at, end, hasRowid, region, strict) {
    const { data } = image, cell = intactAt(data, at, end, hasRowid, this.usable)
    if (!cell) return null
    const match = choose(cell.types, this.layouts, image.owner, hasRowid)
    if (!match && strict) return null
    const cut = at + cell.length > end
    let content, chain = []
    if (cell.local < cell.size && !cut) {
      const payload = this.readChain(image, cell.head, cell.size, hasRowid)
      content = payload && readValues(payload.bytes, cell.headerSize, cell.types, cell.size - payload.missing, this.encoding)
      chain = payload?.parts.slice(1).map(part => part.page) ?? []
    } else content = readValues(data, cell.head + cell.headerSize, cell.types, Math.min(end, cell.head + cell.local), this.encoding)
    if (!content || (strict && !telling(cell.types, content)) || (cut && content.lost.length === cell.types.length)) return null
    return { ...image, region, at, length: Math.min(cell.length, end - at), rowid: hasRowid ? varint(data, cell.rowidAt)[0] : null, types: cell.types, ...content, inferred: [], match, cut, chain }
  }
  /** An intact cell at `at`, of the kind that belongs on this page first. */
  any(image, at, end, region) {
    if (image.data[at] === 0) return null
    const first = !image.owner?.withoutRowid
    return this.take(image, at, end, first, region, true) ?? this.take(image, at, end, !first, region, true)
  }

  /**
   * Size of the free block whose header is at `at`, or 0. Merging leaves old headers inside a larger block, and since new
   * cells are cut from the end of that block, an old header can state more bytes than are left of it.
   */
  blockAt(data, at) {
    if (at + 4 > this.usable) return 0
    const follow = be16(data, at), size = be16(data, at + 2)
    return size >= 4 && at + size <= this.usable && (follow === 0 || (follow > at + size && follow + 4 <= this.usable)) ? size : 0
  }
  /**
   * Tries the damaged form at `at`: first the table the page belongs to, then the others. Another table is only accepted
   * when nothing had to be inferred, because a damaged header fits many layouts.
   */
  mend(image, at, end, region, whole) {
    if (end - at < 8) return null
    const { data } = image, own = this.layouts.filter(layout => image.owner && layout.name === image.owner.name && !layout.dropped)
    // Merging swallows up to three stray bytes, so a cell may also end that far before the next one.
    const ending = offset => offset === end ? 7 : offset > end ? 0 : offset + 4 <= end && this.blockAt(data, offset) ? 5 : offset >= end - 3 ? 1 : 0
    const spill = (head, size) => this.readChain(image, head, size, true)
    for (const group of [own, this.layouts.filter(layout => !own.includes(layout) && allowed(layout, image.owner))]) {
      const tries = group.map(layout => ({ layout, cell: rebuild(data, at, end, layout, this.encoding, this.usable, ending, spill) }))
        .filter(({ cell }) => cell && (!whole || (!cell.cut && ending(at + cell.length))) && (group === own || !image.owner || (!cell.inferred.length && !cell.lost.length)))
      if (!tries.length) continue
      tries.sort((a, b) => b.cell.score - a.cell.score)
      const { layout, cell } = tries[0], others = [...new Set(tries.filter(item => item.cell.score === cell.score && item.layout.name !== layout.name).map(item => item.layout.name))]
      this.found.push({ ...image, region, ...cell, match: { layout, basis: group === own ? 'page' : others.length ? 'several' : 'layout', others } })
      return cell
    }
    return null
  }

  /**
   * Scans bytes that hold no live cell. `block` marks a free block: its first cell starts at `from` and is damaged.
   * `marks` are offsets where cells are known to have started, so an older cell that runs across one ends there.
   */
  scan(image, from, to, region, block, marks = []) {
    const { data } = image, part = data.subarray(from, to)
    this.free += part.length
    if (part.length < 8 || isZero(block ? part.subarray(4) : part)) { this.zero += part.length; return }
    if ((this.budget -= part.length) < 0) { this.exhausted = true; return }
    const intact = []
    for (let at = block ? from + 4 : from; at < to - 3;) {
      let cell = this.any(image, at, to, region)
      if (!cell) { at++; continue }
      // A newer cell may have been written over the end of an older one. Then the older one stops where the newer starts.
      const over = marks.find(mark => mark > at && mark < at + cell.length) ?? this.newer(image, at + 1, at + cell.length, to, region)
      if (over !== null) cell = this.any(image, at, over, region)
      if (cell) { intact.push(cell); this.found.push(cell); at += cell.length } else at = over
    }
    // What lies between intact cells can hold damaged ones: at the block start, and at every older free-block header.
    let start = from
    for (const cell of [...intact, { at: to, length: 0 }]) { this.between(image, start, cell.at, region, block && start === from, from); start = cell.at + cell.length }
  }
  /** Start of an intact cell that begins inside the range and ends behind it. */
  newer(image, from, to, limit, region) {
    for (let at = from; at < to; at++) { const cell = this.any(image, at, limit, region); if (cell && !cell.cut && at + cell.length > to) return at }
    return null
  }
  between(image, from, to, region, block, start) {
    let at = from
    if (block) { const cell = this.mend(image, at, to, region, false); at += cell ? cell.length : 4 }
    // The untouched gap is zero, and zeros in front of a cell look like a header. A real old header follows other content.
    else if (from === start) while (at < to && image.data[at] === 0) at++
    while (at + 8 <= to) {
      const size = this.blockAt(image.data, at), cell = size >= 8 ? this.mend(image, at, Math.min(at + size, to), region, at + size <= to) : null
      at += cell ? cell.length : 1
    }
  }

  /**
   * Cell pointers that are no longer counted lie between the pointer array and the free space. After a page was emptied in
   * one step they are its complete last array. An interior page keeps a page number in front of them.
   */
  oldPointers(data, from, to) {
    const run = start => { const list = []; for (let at = start; at + 2 <= to; at += 2) { const value = be16(data, at); if (value < start || value >= this.usable) break; list.push(value) } return { list, end: start + list.length * 2 } }
    const plain = run(from), behind = from + 6 <= to ? run(from + 4) : plain
    return plain.list.length || !behind.list.length || data[from] ? plain : behind
  }
  /** `cells`: also read the cells the page's own pointers name (freed pages and replaced page versions). */
  page(image, { cells = false, used = 0 } = {}) {
    const { data } = image
    if (used) { const { list, end } = this.oldPointers(data, used, this.usable); this.scan(image, end, this.usable, 'unallocated space', false, list); return }
    let page = null
    try { page = btreePage(data, image.page, this.usable) } catch { /* A damaged header leaves the scan below. */ }
    if (!page) { if (cells && !isZero(data)) this.scan(image, 0, this.usable, 'unallocated space', false); return }
    const records = page.type === 13 || (page.type !== 5 && Boolean(image.owner ? image.owner.withoutRowid : this.layouts.some(layout => !layout.hasRowid))), ranges = []
    if (cells && !records && page.type !== 5) this.indexPages++
    if (cells && records) for (const at of page.cells) { const cell = this.take(image, page.leaf ? at : at + 4, this.usable, page.type === 13, 'cell', false); if (cell) this.found.push(cell) }
    for (let block = page.firstFree, last = 0; block > last && block + 4 <= this.usable; last = block, block = be16(data, block)) { const size = be16(data, block + 2); if (size < 4 || block + size > this.usable) break; ranges.push([block, block + size]) }
    const { list, end } = this.oldPointers(data, page.gap, Math.min(page.content, this.usable))
    this.scan(image, end, Math.min(page.content, this.usable), 'unallocated space', false, page.cells.length ? [] : list)
    for (const [from, to] of ranges) this.scan(image, from, to, 'free block', true)
  }
}

// -- comparison with rows that still exist ---------------------------------------------------------------------------------
const print = value => value === null ? '' : value instanceof Uint8Array ? `x${hex(value)}` : `${typeof value === 'string' ? 't' : 'n'}${value}`
const signature = values => values.map(print).join('\u0001')
const SHARED = 24
/** The text columns a record starts with, joined: what a damaged row shows when the boundaries between them are lost. */
function leadingText(values, count = values.length) {
  let text = ''
  for (const value of values.slice(0, count)) { if (typeof value === 'string') text += value; else if (value !== null) break }
  return text
}
/** Rows of one table by whole content, by leading text, and by single values that at most a few rows share. */
function contentIndex(entry) {
  const whole = new Map(), single = new Map(), texts = new Map()
  for (const [key, row] of entry.rows) {
    const { values } = row.record, text = signature(values), leading = new Set(values.map((_, slot) => leadingText(values, slot + 1)))
    if (!whole.has(text)) whole.set(text, key)
    for (const start of leading) if (start.length > 3) { const keys = texts.get(start); if (!keys) texts.set(start, [key]); else if (keys.length <= SHARED) keys.push(key) }
    values.forEach((value, slot) => {
      if (value === null || value === '') return
      const id = `${slot}\u0001${print(value)}`, keys = single.get(id)
      if (!keys) single.set(id, [key])
      else if (keys.length <= SHARED) keys.push(key)
    })
  }
  return { whole, single, texts }
}
/**
 * A row that already says everything a damaged candidate says: the same known values and, where the boundaries of the first
 * columns are lost, the same text in them. Without any known value the text can run into the next columns.
 */
function covering(candidate, entry, index) {
  const { values, lost, remains } = candidate, known = values.flatMap((value, slot) => lost.includes(slot) ? [] : [[slot, print(value)]]), keys = new Set()
  if (remains) for (let length = remains.length; length > 3; length--) { for (const key of index.texts.get(remains.slice(0, length)) ?? []) keys.add(key); if (known.length) break }
  else for (const [slot, value] of known) for (const key of index.single.get(`${slot}\u0001${value}`) ?? []) keys.add(key)
  for (const key of keys) {
    const row = entry.rows.get(key).record.values
    if (known.every(([slot, value]) => print(row[slot] ?? null) === value) && (!remains || !known.length || leadingText(row, lost.length) === remains)) return key
  }
  return null
}
/**
 * The live row that agrees best with the readable values of a candidate: `{ key, agree, compared }`. A row that agrees
 * everywhere is found through any of its rarer values; a similar row has to share a value that no other row has.
 */
function nearest(candidate, entry, index) {
  const known = candidate.values.flatMap((value, slot) => value === null || value === '' || candidate.lost.includes(slot) ? [] : [[slot, print(value)]]), votes = new Map()
  for (const [slot, value] of known) {
    const keys = index.single.get(`${slot}\u0001${value}`) ?? []
    if (keys.length > SHARED) continue
    for (const key of keys) votes.set(key, (votes.get(key) ?? 0) + (keys.length === 1 ? SHARED : 1))
  }
  let best = null
  if (!known.length) return null
  // A partial row whose values are all common in live rows tells nothing that the live rows do not.
  if (!votes.size && candidate.lost.length && known.every(([slot, value]) => index.single.has(`${slot}\u0001${value}`))) return { key: null, agree: known.length, compared: known.length }
  for (const [key, weight] of votes) {
    const live = entry.rows.get(key).record.values, agree = known.filter(([slot, value]) => value === print(live[slot] ?? null)).length
    if (agree < known.length && weight < SHARED) continue
    if (!best || agree > best.agree) best = { key, agree, compared: known.length }
  }
  return best
}

/**
 * Every candidate of a database, with an optional parsed log. Rows that are live in the main file or in the state with the
 * log are not listed. `{ rows, copies, space, caveat, warnings }`, sorted by source, page and offset.
 */
export function recoverRows(main, log = null, { limit = LIMITS.rows } = {}) {
  const warnings = [], problems = [], states = [main]
  if (log) { const applied = applyLog(main, log); if (applied !== main) states.push(applied) }
  const newest = states.at(-1), encoding = newest.encoding, usable = newest.usable
  const views = states.map(db => { const schema = readSchema(db, problems); return { db, schema, map: mapPages(db, schema, problems), index: rowIndex(db, schema, { problems, limit: LIMITS.records * 5 }) } })
  if (views.some(view => !view.index.full)) warnings.push(`Only the first ${LIMITS.records * 5} live rows were compared; a listed row may still exist`)

  // Layouts: today's tables, tables of earlier commits, and dropped tables whose definition is still in free space.
  const layouts = new Map(), current = new Set(tablesOf(views.at(-1).schema).map(table => table.name))
  const learn = (table, rows, dropped) => { if (!table.columns) return; const key = `${table.name}\u0001${table.sql}`; if (!layouts.has(key)) layouts.set(key, layoutOf(table, rows, dropped)) }
  for (const view of [...views].reverse()) for (const table of tablesOf(view.schema)) learn(table, view.index.tables.get(table.name)?.rows, !current.has(table.name))
  if (log?.kind === 'wal') for (const commit of log.commits.slice(-20, -1)) for (const table of tablesOf(readSchema(applyLog(main, log, commit.number), []))) learn(table, null, !current.has(table.name))

  const images = []
  for (const [position, { db, map }] of views.entries()) {
    const free = readFreelist(db, []), trunk = new Map(free.trunks.map(item => [item.page, item.used]))
    for (let number = 1; number <= db.count; number++) {
      const origin = db.origin(number), use = map.get(number)
      // In the state with a log, pages that still come from the main file were already read.
      if (position > 0 && origin.from === 'main') continue
      let data
      try { data = db.page(number) } catch { continue }
      const freed = !use || use.use.startsWith('freelist')
      images.push({ image: { data, page: number, from: origin.from, frame: origin.frame ?? null, fileOffset: origin.offset, owner: use?.owner ?? null, state: use ? freed ? 'freelist page' : 'page in use' : 'page without an owner' }, options: { cells: freed, used: trunk.get(number) ?? 0 }, skip: use?.use === 'overflow' || use?.use === 'pointer map' })
    }
  }
  const owners = number => views.at(-1).map.get(number)?.owner ?? views[0].map.get(number)?.owner ?? null
  if (log) for (const frame of log.frames) {
    if (log.kind === 'wal' && frame.current) continue
    if (frame.checksum === false && frame.state !== 'stale') continue
    images.push({ image: { data: frame.data, page: frame.page, from: log.kind, frame: frame.index, fileOffset: frame.offset + (log.kind === 'wal' ? 24 : 0), owner: owners(frame.page), state: log.kind === 'wal' ? `${frame.state === 'committed' ? 'replaced' : frame.state} log frame` : 'journal page image' }, options: { cells: true }, skip: false })
  }

  const inUse = number => { const use = views.at(-1).map.get(number)?.use; return Boolean(use) && use !== 'freelist leaf' }
  const readChain = (image, head, size, hasRowid) => { try { return readPayload(newest, image.page, image.data, head, size, hasRowid, number => !inUse(number)) } catch (error) { if (error instanceof FormatError) return null; throw error } }
  const run = (list, known) => { const carver = new Carver({ encoding, usable, layouts: known, readChain }); for (const { image, options, skip } of list) if (!skip) carver.page(image, options); return carver }

  const isSchema = item => item.image.owner?.name === 'sqlite_schema' || item.image.page === 1
  const dropped = run(images.filter(isSchema), [...layouts.values()].filter(layout => layout.name === 'sqlite_schema')).found
  for (const { values } of dropped) if (values[0] === 'table' && typeof values[4] === 'string' && !current.has(values[1])) { try { learn({ ...parseTable(values[4]), type: 'table', sql: values[4], root: 0 }, null, true) } catch { /* The definition itself is damaged. */ } }
  const carver = run(images, [...layouts.values()])
  if (carver.exhausted) warnings.push(`Free space beyond ${SCAN_BYTES / 1048576} MB was not scanned`)

  // Leave out copies of live rows, merge repeated finds, and describe the rest.
  const contents = new Map(), rows = [], byContent = new Map()
  // An existing row is named in its newest state. That state gets its suffix only where it differs from the main file.
  const liveId = ({ entry, inLog }, key) => { const row = entry.rows.get(key), before = views[0].index.tables.get(entry.table.name)?.rows.get(key); return `${rowId(entry.table, row)}${inLog && !(before && equal(before.cell.payload.bytes, row.cell.payload.bytes)) ? `@${log.kind}` : ''}` }
  let copies = 0
  for (const found of carver.found) {
    const { match } = found, table = match?.layout.table ?? null, name = match?.layout.name ?? null
    const live = views.map((view, i) => { const entry = name === null ? null : view.index.tables.get(name); if (!entry) return null; const id = `${i}${name}`; if (!contents.has(id)) contents.set(id, contentIndex(entry)); return { entry, content: contents.get(id), inLog: i > 0 } }).filter(Boolean), newestFirst = log?.kind === 'journal' ? live : [...live].reverse()
    const text = signature(found.values), key = table?.withoutRowid && table.primaryKey.every(index => !found.lost.includes(table.columns[index].slot)) ? rowKey(table, { values: table.columns.map(column => column.slot < 0 ? null : found.values[column.slot] ?? null) }) : found.rowid === null ? null : String(found.rowid)
    let relation = 'none', holder = null, other = null
    if (key !== null && live.some(({ entry }) => { const row = entry.rows.get(key); return row && (found.lost.length ? sameWhereKnown(found, row) : signature(row.record.values) === text) })) { copies++; continue }
    if (key !== null) { holder = newestFirst.find(({ entry }) => entry.rows.has(key)) ?? null; if (holder) { relation = 'earlier version'; other = key } } else if (!found.lost.length && live.some(({ content }) => content.whole.has(text))) { copies++; continue } else {
      const near = newestFirst.map(item => { const best = nearest(found, item.entry, item.content); return best && { ...best, item } }).find(Boolean)
      if (near && near.agree === near.compared) { copies++; continue }
      if (near && near.agree * 2 >= near.compared) { relation = 'similar'; holder = near.item; other = near.key }
    }
    if (relation === 'none' && found.remains && live.some(({ entry, content }) => covering(found, entry, content) !== null)) { copies++; continue }
    const missing = found.lost.map(slot => match ? match.layout.columns[slot].name : `column ${slot + 1}`), cells = describe(found), now = holder && cellsOf(holder.entry.rows.get(other))
    const row = {
      id: `recovered/${found.from === 'main' ? '' : `${found.from}${found.frame}-`}${found.from === 'main' ? `${found.page}-` : ''}${found.at}`, table: name, others: match?.others ?? [], basis: match?.basis ?? 'none', dropped: Boolean(match?.layout.dropped), layout: match?.layout ?? null,
      rowid: found.rowid === null ? null : String(found.rowid), key, values: found.values, types: found.types, cells, lost: missing, remains: found.remains ?? null, inferred: found.inferred.map(slot => match.layout.columns[slot].name),
      completeness: found.lost.length ? 'partial' : table?.withoutRowid || found.rowid !== null ? 'complete' : 'rowid lost',
      source: found.region === 'cell' ? found.state : found.state === 'page in use' ? found.region : `${found.region} of a ${found.state}`, region: found.region, holder: found.state, from: found.from, frame: found.frame, page: found.page, offset: found.at, length: found.length, fileOffset: found.fileOffset + found.at,
      relation, current: holder && liveId(holder, other), differs: now ? Object.fromEntries(Object.keys(cells).filter(column => Object.hasOwn(now, column) && now[column] !== cells[column]).map(column => [column, now[column]])) : {}, also: [],
    }
    // The same row can survive in several places. The first complete find is listed and names the others.
    const content = `${name}\u0001${text}\u0001${found.lost}\u0001${row.remains ?? ''}`, group = byContent.get(content) ?? [], twin = group.find(item => item.key === row.key || item.key === null || row.key === null)
    if (!twin) { rows.push(row); byContent.set(content, [...group, row]); continue }
    if (twin.key === null && row.key !== null) { const also = [twin.id, ...twin.also]; Object.assign(twin, row, { also }) } else twin.also.push(row.id)
  }
  const listed = absorb(rows)
  if (listed.length > limit) warnings.push(`Only the first ${limit} of ${listed.length} candidates are listed`)
  if (carver.indexPages) warnings.push(`${carver.indexPages} freed index pages were not decoded: they repeat single columns, not whole rows`)
  return { rows: listed.slice(0, limit), total: listed.length, copies, space: { scanned: carver.free, zero: carver.zero, freelistPages: newest.header.freelistCount }, caveat: CAVEAT, warnings: [...warnings, ...new Set(problems)] }
}

/** A row can be complete on one page and damaged on another. The damaged find is then only named by the complete one. */
function absorb(rows) {
  const tables = new Map()
  for (const row of rows) if (row.completeness !== 'partial' && row.table !== null) { if (!tables.has(row.table)) tables.set(row.table, { rows: new Map() }); tables.get(row.table).rows.set(row, { record: { values: row.values } }) }
  const indexes = new Map([...tables].map(([name, entry]) => [name, contentIndex(entry)]))
  return rows.filter(row => {
    if (row.completeness !== 'partial' || !tables.has(row.table)) return true
    const lost = row.lost.map(name => row.layout.columns.findIndex(column => column.name === name)), holder = covering({ ...row, lost }, tables.get(row.table), indexes.get(row.table))
    if (!holder || (row.rowid !== null && holder.rowid !== null && row.rowid !== holder.rowid)) return true
    holder.also.push(row.id, ...row.also)
    return false
  })
}
function sameWhereKnown(found, row) { return found.values.every((value, slot) => found.lost.includes(slot) || print(value) === print(row.record.values[slot] ?? null)) }
/** Cells in the table's own column order; columns that are lost are left out instead of being shown as empty. */
function describe(found) {
  const { match, values, types, lost } = found
  if (!match) return cellsOf({ columns: values.map((_, slot) => ({ name: `column ${slot + 1}` })), values, types: types.map(serialClass) })
  const { table } = match.layout, kept = table.columns.map((column, index) => ({ column, index })).filter(({ column }) => column.slot >= 0 && !lost.includes(column.slot) && !(column.alias && found.rowid === null))
  const pick = ({ column }) => column.alias ? [found.rowid, 'integer'] : column.slot >= values.length ? [column.default?.value ?? null, column.default?.type ?? 'null'] : column.affinity === 'real' && serialClass(types[column.slot]) === 'integer' ? [Number(values[column.slot]), 'real'] : [values[column.slot], serialClass(types[column.slot])]
  return cellsOf({ columns: kept.map(item => item.column), values: kept.map(item => pick(item)[0]), types: kept.map(item => pick(item)[1]) })
}

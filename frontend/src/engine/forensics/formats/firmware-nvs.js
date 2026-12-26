/**
 * ESP-IDF non-volatile storage (NVS): pages of 4096 bytes with 126 entries of 32 bytes and two state bits per entry.
 *
 * An update writes a new entry and then clears the state bits of the old one, so earlier values stay readable until the
 * driver recycles the page. The bits only say "erased". That a newer value replaced an entry is worked out here from the
 * write order (page sequence, then position), and such a row is always labelled "superseded".
 *
 * Row states: current (the firmware reads this value), superseded (a later entry has the same namespace and key), erased
 * (no later entry exists), purged (overwritten with zeros), ignored (marked as written, but the driver would discard it:
 * damaged page, interrupted write, blob data without an index), leftover (a value in pages that no partition refers to any more).
 *
 * To recycle a page, the driver opens a new one, copies the valid entries to its top and erases the old page. Nothing marks a
 * copy, so entries at the top of a page that was opened that way get a note: their place says nothing about their age.
 */
import { FormatError, cstring, f64, hex, i8, i32, i64, isZero, text, u16, u32, u64 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { LIMITS } from '../limits.js'

const PAGE = 4096, SLOT = 32, SLOTS = 126, SEED = 0xffffffff
const PAGE_STATES = { 0xffffffff: 'empty', 0xfffffffe: 'active', 0xfffffffc: 'full', 0xfffffff8: 'freeing', 0xfffffff0: 'corrupt' }
const EMPTY = 3, WRITTEN = 2, CLEARED = 0
const wide = value => (value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(value) : String(value))
const NUMBERS = {
  0x01: ['u8', b => b[0]], 0x11: ['i8', b => i8(b, 0)], 0x02: ['u16', b => u16(b, 0)], 0x12: ['i16', b => (u16(b, 0) << 16) >> 16],
  0x04: ['u32', b => u32(b, 0)], 0x14: ['i32', b => i32(b, 0)], 0x08: ['u64', b => wide(u64(b, 0))], 0x18: ['i64', b => wide(i64(b, 0))],
  0x24: ['float', b => new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true)], 0x28: ['double', b => f64(b, 0)],
}
const STRING = 0x21, BLOB_V1 = 0x41, BLOB_DATA = 0x42, BLOB_INDEX = 0x48
const SIZED = { [STRING]: 'string', [BLOB_V1]: 'blob', [BLOB_DATA]: 'blob data' }

const MOST = 8 * LIMITS.records, SPELLED = 30

const isErased = b => { for (let i = 0; i < b.length; i++) if (b[i] !== 0xff) return false; return true }
const headerOk = (b, at) => crc32(b.subarray(at + 4, at + 28), SEED) === u32(b, at + 28)

const isPage = (b, at) => !isErased(b.subarray(at, at + SLOT)) && u32(b, at) in PAGE_STATES && b[at + 8] >= 0xfe && headerOk(b, at)
/** True when the first used page has a valid header. The very first page can be the erased spare one. */
export function isNvs(b) {
  for (let at = 0; at + PAGE <= b.length && at < 16 * PAGE; at += PAGE) if (!isErased(b.subarray(at, at + SLOT))) return isPage(b, at)
  return false
}
/** True when any page has a valid header, for areas where other data or a damaged page may come first. */
export function hasNvsPage(b) {
  for (let at = 0; at + PAGE <= b.length; at += PAGE) if (isPage(b, at)) return true
  return false
}

function readPage(b, index) {
  const at = index * PAGE, page = { index, state: PAGE_STATES[u32(b, at)] ?? 'unknown', sequence: null, version: null, usable: false }
  if (page.state === 'empty') return { ...page, state: isErased(b.subarray(at, at + PAGE)) ? 'empty' : 'corrupt' }
  page.sequence = u32(b, at + 4)
  page.version = 0x100 - b[at + 8]
  page.crcOk = headerOk(b, at)
  page.usable = page.crcOk && ['active', 'full', 'freeing'].includes(page.state)
  return page
}

/** One item: a header entry and, for strings and blobs, the data entries behind it. Null when the header is not valid. */
function readItem(b, page, index) {
  const at = page * PAGE + 64 + index * SLOT, head = b.subarray(at, at + SLOT)
  if (crc32(head.subarray(8), crc32(head.subarray(0, 4), SEED)) !== u32(head, 4)) return null
  const [ns, kind, span, chunk] = head, field = head.subarray(24)
  if (span < 1 || index + span > SLOTS) return null
  const item = { page, index, at, ns, kind, span, chunk, key: cstring(head, 8, 16), type: `type 0x${hex(head.subarray(1, 2))}`, value: null, size: null, data: null, problem: null }
  if (Object.hasOwn(NUMBERS, kind)) { item.type = NUMBERS[kind][0]; item.value = NUMBERS[kind][1](field) }
  else if (Object.hasOwn(SIZED, kind)) {
    item.type = SIZED[kind]; item.size = u16(field, 0)
    if (Math.ceil(item.size / SLOT) !== span - 1) item.problem = 'its size does not match the entries it occupies'
    else {
      item.data = b.slice(at + SLOT, at + SLOT + item.size)
      if (crc32(item.data, SEED) !== u32(field, 4)) item.problem = 'its data fails the CRC-32'
    }
  } else if (kind === BLOB_INDEX) { item.type = 'blob'; item.size = u32(field, 0); item.count = field[4]; item.start = field[5] }
  else item.problem = 'its type is not known to this reader'
  return item
}

/** Blob bytes for a table cell: text when all of it is printable, otherwise the first bytes in hexadecimal. */
function preview(data) {
  const body = data.length > 1 && data[data.length - 1] === 0 ? data.subarray(0, data.length - 1) : data
  if (body.length && body.every(byte => (byte >= 0x20 && byte < 0x7f) || byte === 9 || byte === 10 || byte === 13)) return text(body)
  return `${hex(data.subarray(0, 64), ' ')}${data.length > 64 ? ` … (${data.length} bytes)` : ''}`
}

/** A damaged or encrypted partition can have a problem on every page, so only the first ones are spelled out. */
const brief = list => (list.length > SPELLED ? [...list.slice(0, SPELLED), `${list.length - SPELLED} more problems like these`] : list)

/** Reads every entry: without the newest ones an old value would look current. Only the table of the reader is cut. */
export function parseNvs(b) {
  if (b.length < PAGE) throw new FormatError(`An NVS partition has pages of ${PAGE} bytes; only ${b.length} bytes are available`)
  const warnings = [], problems = [], items = [], purged = [], count = Math.floor(b.length / PAGE)
  const pages = Array.from({ length: count }, (_, index) => readPage(b, index))
  if (!pages.some(page => ['active', 'full', 'freeing'].includes(page.state)) && pages.some(page => page.state !== 'empty')) throw new FormatError('No NVS page header was found')
  if (b.length % PAGE) warnings.push(`The last ${b.length % PAGE} bytes are not a full page and were not read`)
  // Pages in write order. A page whose header cannot be trusted has no usable sequence number and comes last.
  const order = pages.filter(page => page.state !== 'empty').sort((x, y) => Number(y.usable) - Number(x.usable) || x.sequence - y.sequence || x.index - y.index)
  let failed = 0, position = 0
  for (const page of order) {
    if (page.crcOk === false) problems.push(`Page ${page.index}: the page header fails its CRC-32, so the firmware ignores this page`)
    else if (!page.usable) problems.push(`Page ${page.index}: page state "${page.state}", so the firmware ignores this page`)
    if (page.usable && page.version > 2) problems.push(`Page ${page.index}: page format ${page.version} is newer than this reader knows`)
    const bad = [], broken = []
    for (let index = 0; index < SLOTS;) {
      const at = page.index * PAGE + 64 + index * SLOT, bits = (b[page.index * PAGE + 32 + (index >> 2)] >> ((index & 3) * 2)) & 3
      if (bits === EMPTY && isErased(b.subarray(at, at + SLOT))) { index++; continue }
      const item = readItem(b, page.index, index)
      if (!item) {
        const before = purged.at(-1)
        if (bits !== CLEARED) bad.push(index)
        else if (!isZero(b.subarray(at, at + SLOT))) broken.push(index)
        else if (before?.page === page.index && before.index + before.slots === index) before.slots++
        else purged.push({ page: page.index, index, slots: 1, at, order: position++, sequence: page.sequence })
        index++; continue
      }
      if (items.length >= MOST) throw new FormatError(`This area has more than ${MOST} NVS entries, too many to put them in order here`)
      let whole = true
      for (let slot = index; slot < index + item.span; slot++) if (((b[page.index * PAGE + 32 + (slot >> 2)] >> ((slot & 3) * 2)) & 3) !== bits) whole = false
      const written = bits === WRITTEN && whole
      items.push({ ...item, order: position++, sequence: page.sequence, written, live: written && page.usable, cleared: bits === CLEARED, usable: page.usable })
      if (item.problem) problems.push(`entry/${page.index}-${index} (${item.key}): ${item.problem}`)
      index += item.span
    }
    failed += bad.length + broken.length
    if (bad.length) problems.push(`Page ${page.index}: ${bad.length} used ${bad.length === 1 ? 'entry has' : 'entries have'} no valid header, first at entry/${page.index}-${bad[0]} (CRC-32)`)
    if (broken.length) problems.push(`Page ${page.index}: ${broken.length} erased ${broken.length === 1 ? 'entry has' : 'entries have'} no valid header, first at entry/${page.index}-${broken[0]} (CRC-32): damage, or an interrupted write that the driver discarded later`)
  }
  warnings.push(...brief(problems))
  if (failed && !items.length) warnings.push('No entry passes its CRC-32. NVS encryption leaves the page headers readable and encrypts the entries: look for an nvs_keys partition.')
  link(items)
  return { pages, order, items, purged, warnings }
}

/**
 * Marks entries that may be copies from a recycled page. A partition of n pages fills n - 1 of them before the driver has to
 * recycle, so that starts with sequence number n - 1. The copies come first and hold every key once. The first repeated
 * key was therefore written by the firmware, and so was everything behind it.
 */
function markCopies(items, count) {
  let page = null, seen = null
  for (const item of items) {
    if (item.page !== page) { page = item.page; seen = item.usable && item.sequence >= count - 1 ? new Set() : null }
    if (!seen) continue
    const name = `${item.ns}/${item.key}/${item.kind === BLOB_DATA ? item.chunk : ''}`
    if (seen.has(name)) seen = null
    else { seen.add(name); item.copy = true }
  }
}

/** Sequence numbers below the newest one that no page has. */
function missingPages(order) {
  const out = []
  let next = 0
  for (const { sequence } of order.filter(page => page.usable)) {
    if (sequence > next) out.push(sequence === next + 1 ? String(next) : `${next} to ${sequence - 1}`)
    next = sequence + 1
  }
  return out
}

const isKnown = item => item.live || (item.cleared && item.usable)
/**
 * The entry that replaced each one in the history of a key. A page with a damaged header has no trusted sequence number, so for its
 * entries only facts that need none count: the order inside the page, and that a value still marked as written is newer than the
 * erased ones.
 */
function successors(list) {
  const out = new Map(), written = list.find(item => item.written) ?? null, stray = list.find(item => item.written && !item.usable) ?? null
  let known = null, near = null
  for (let n = list.length - 1; n >= 0; n--) {
    const item = list[n]
    out.set(item, known ?? (near?.page === item.page ? near : null) ?? (item.usable ? stray : written))
    if (isKnown(item)) known = item
    if (item.written || item.cleared) near = item
  }
  return out
}

/** Fills in names, blob contents and row states. `items` are in write order. */
function link(items) {
  const names = new Map(), history = new Map(), chunks = new Map(), data = items.filter(item => item.kind === BLOB_DATA)
  const push = (map, key, item) => { if (!map.has(key)) map.set(key, []); map.get(key).push(item) }
  for (const item of items) if (item.ns === 0 && item.kind === 1 && (item.live || !names.has(item.value))) names.set(item.value, item.key)
  for (const item of items) {
    item.namespace = item.ns === 0 ? '' : names.get(item.ns) ?? `#${item.ns} (name not found)`
    push(...(item.kind === BLOB_DATA ? [chunks, chunkName(item, item.chunk)] : [history, `${item.ns}/${item.key}`]), item)
  }
  for (const list of history.values()) {
    const next = successors(list), last = list.findLast(item => item.live)
    for (const item of list) {
      if (item === last) item.state = 'current'
      else if (item.live) { item.state = 'superseded'; item.by = next.get(item); item.note = 'still marked as written: power was probably lost during the update' }
      else if (item.cleared) { item.by = next.get(item); item.state = item.by ? 'superseded' : 'erased' }
      else { item.state = 'ignored'; item.note = 'its state bits are incomplete: an interrupted write' }
      if (!item.usable) item.note = 'on a page the firmware ignores'
    }
  }
  for (const item of items) if (item.kind === BLOB_INDEX) assemble(item, chunks)
  for (const item of data) {
    if (item.owner) item.state = item.owner.state === 'current' && !item.live ? 'erased' : item.owner.state
    else if (item.live) { item.state = 'ignored'; item.note = 'blob data without an index: the driver discards it at the next start' }
    else if (item.cleared) item.state = history.get(`${item.ns}/${item.key}`)?.at(-1).order > item.order ? 'superseded' : 'erased'
    else { item.state = 'ignored'; item.note = item.usable ? 'an interrupted write' : 'on a page the firmware ignores' }
    item.value = item.data && !item.problem ? preview(item.data) : null
  }
}

/** Chunks and their index are written and erased together, so only chunks in the same condition can belong to an index. */
const chunkName = (item, chunk) => `${item.ns}/${item.key}/${chunk}/${item.live}/${item.cleared}`
/**
 * Joins the chunks of one blob index. A replacement blob uses the other chunk range, so old and new data do not mix. The driver
 * writes the data before the index, so for an old index the last chunk before it counts. Every chunk belongs to one index only.
 */
function assemble(index, chunks) {
  const parts = []
  for (let n = 0; n < index.count; n++) {
    const list = chunks.get(chunkName(index, index.start + n))
    if (!list?.length) continue
    let from = 0, to = list.length
    while (from < to) { const middle = (from + to) >> 1; if (list[middle].order < index.order) from = middle + 1; else to = middle }
    const [part] = list.splice(index.live ? list.length - 1 : Math.max(0, from - 1), 1)
    part.owner = index; parts.push(part)
  }
  const good = parts.filter(part => !part.problem)
  if (good.length < index.count) { index.note = [index.note, `${good.length} of ${index.count} blob chunks are readable`].filter(Boolean).join('; '); return }
  const size = good.reduce((sum, part) => sum + part.data.length, 0)
  if (size !== index.size) { index.note = `the chunks hold ${size} bytes, the index says ${index.size}`; return }
  index.data = new Uint8Array(size)
  let at = 0
  for (const part of good) { index.data.set(part.data, at); at += part.data.length }
  index.parts = good.map(part => `entry/${part.page}-${part.index}`)
}

const WORDS = { current: 'Current value', superseded: 'Superseded value', erased: 'Erased value', ignored: 'Ignored entry', leftover: 'Leftover value' }

export function nvsReader(b, { name: source = '' } = {}) {
  const { pages, order, items, purged, warnings } = parseNvs(b), leftover = /^\$Unreferenced/.test(source)
  // A page outside every partition is not read by the firmware, so nothing in it may be called current.
  if (leftover) {
    for (const item of items) if (item.state === 'current') item.state = 'leftover'
    warnings.unshift('These pages lie outside every partition of the table. "leftover" values were current when the pages were last in use; the firmware does not read them now.')
  } else {
    if (!pages.some(page => page.state === 'empty')) warnings.push('No empty page: the driver always keeps one, so the partition may be cut short')
    if (order.length && !pages.some(page => page.state === 'active')) warnings.push('No active page: the newest page is missing or damaged, or the device stopped between two pages')
  }
  const missing = missingPages(order), gaps = `${missing.slice(0, 16).join(', ')}${missing.length > 16 ? ', …' : ''}`
  if (missing.length) warnings.push(`No page has the sequence ${missing.length > 1 || / to /.test(gaps) ? 'numbers' : 'number'} ${gaps}: the driver recycled these pages, or they are not in this file. Values that stood only there are lost`)
  markCopies(items, leftover ? 3 : Math.max(3, pages.length)) // a partition has at least three pages
  const tally = state => items.filter(item => item.state === state && item.ns !== 0 && item.kind !== BLOB_DATA).length
  let rows = items.map(item => {
    const id = `entry/${item.page}-${item.index}`, name = item.ns === 0
    const value = item.value ?? (item.data && !item.problem ? (item.kind === STRING ? text(item.data).replace(/\0.*$/s, '') : preview(item.data)) : '')
    const note = [
      item.by ? `replaced by entry/${item.by.page}-${item.by.index}` : item.state === 'erased' ? 'no later value' : '', item.note, item.problem,
      item.copy ? 'may be a copy from a recycled page' : '', item.parts?.length ? `data in ${item.parts.join(', ')}` : '', item.kind === BLOB_DATA ? `chunk ${item.chunk & 0x7f}${item.owner ? ` of entry/${item.owner.page}-${item.owner.index}` : ''}` : '',
    ].filter(Boolean).join('; ')
    const label = name ? `namespace ${item.key} has index ${value}` : `${item.namespace}.${item.key} = ${typeof value === 'number' ? value : JSON.stringify(value)}`
    return {
      id, stamp: null, kind: `nvs ${item.state}`, text: `${WORDS[item.state]}: ${label} (${name ? 'namespace' : item.type}${note ? `; ${note}` : ''})`, order: item.order,
      cells: { state: item.state, namespace: name ? item.key : item.namespace, key: name ? '' : item.key, type: name ? 'namespace' : item.type, value, sequence: item.sequence, size: item.size ?? '', offset: `0x${item.at.toString(16)}`, note },
    }
  })
  for (const { page, index, slots, at, sequence, order: place } of purged) {
    const note = `${slots === 1 ? 'an erased entry' : `${slots} erased entries`} of zeros: ESP-IDF 6.1 overwrites removed values like this, but behind a damaged entry it can also be the data of that entry`
    rows.push({ id: `entry/${page}-${index}`, stamp: null, kind: 'nvs purged', text: `Purged: ${note}`, order: place, cells: { state: 'purged', namespace: '', key: '', type: '', value: '', sequence, size: slots * SLOT, offset: `0x${at.toString(16)}`, note } })
  }
  rows.sort((x, y) => x.order - y.order).forEach(row => { delete row.order })
  const all = rows.length
  if (all > LIMITS.records) {
    // The oldest old values go first. A current value is left out only when there are more of them than the table can hold.
    let extra = all - LIMITS.records
    rows = rows.filter(row => /^(?:current|leftover)$/.test(row.cells.state) || extra-- <= 0).slice(-LIMITS.records)
    warnings.unshift(`Only ${LIMITS.records} of ${all} entries are listed: the oldest replaced and erased values are left out`)
  }
  const used = order.map(page => `${page.index} (${page.state}, sequence ${page.sequence ?? 'unknown'})`), empty = pages.length - order.length
  return {
    title: 'ESP32 key-value storage (NVS)', columns: ['state', 'namespace', 'key', 'type', 'value', 'sequence', 'size', 'offset', 'note'], rows, warnings,
    info: {
      'Page format': order.length ? [...new Set(order.map(page => page.version ?? 'unknown'))].join(', ') : 'none', 'Pages in write order': `${used.slice(0, 16).join(', ') || 'none'}${used.length > 16 ? ', …' : ''}; ${empty} empty`,
      'Missing page sequences': gaps || 'none',
      Namespaces: [...new Set(items.filter(item => item.ns === 0).map(item => item.key))].join(', ') || 'none',
      [items.some(item => item.state === 'leftover') ? 'Leftover values' : 'Current values']: tally('current') + tally('leftover'), 'Superseded values': tally('superseded'), 'Erased values': tally('erased'),
      'Write order': 'NVS stores no times. Page sequence and position show the order of writing, except for entries that the driver copied from a recycled page: they can be older than their place suggests, and the note says "may be a copy".',
    },
  }
}

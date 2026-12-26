/**
 * Registry hives, regf format 1.2 to 1.6. The reader walks keys and values, and searches free cells for deleted keys and
 * values that Windows has not overwritten. Offsets inside a hive count from the first bin, 4096 bytes into the file.
 * Not supported: replaying the transaction logs (.LOG1, .LOG2), format 1.1, remnants inside cells that are in use, and
 * cells that are marked as in use although nothing refers to them. Not checked: the order of subkeys, two subkeys with one
 * name, and whether a key names the parent that lists it.
 */
import { FormatError, be32, concat, guid, hex, i32, isAscii, isZero, need, text16, u16, u32, u64 } from '../bytes.js'
import { fromFiletime } from '../time.js'
import { LIMITS } from '../limits.js'
import { decodeKey, decodeValue } from './windows-artifacts.js'
import { plausibleFiletime } from './windows-values.js'

const BASE = 4096, BIG = 16344, NONE = new Uint8Array(0)
const TYPES = ['REG_NONE', 'REG_SZ', 'REG_EXPAND_SZ', 'REG_BINARY', 'REG_DWORD', 'REG_DWORD_BIG_ENDIAN', 'REG_LINK', 'REG_MULTI_SZ', 'REG_RESOURCE_LIST', 'REG_FULL_RESOURCE_DESCRIPTOR', 'REG_RESOURCE_REQUIREMENTS_LIST', 'REG_QWORD']
/** Device properties below Enum use the DEVPROPTYPE number with 0xffff in the upper half. */
const PROPERTIES = { 0x03: 'byte', 0x07: 'uint32', 0x09: 'uint64', 0x0d: 'GUID', 0x10: 'FILETIME', 0x11: 'boolean', 0x12: 'string', 0x1003: 'binary', 0x2012: 'string list' }
const isProperty = type => type >>> 16 === 0xffff
export const typeName = type => TYPES[type] ?? (isProperty(type) ? `device property (${PROPERTIES[type & 0xffff] ?? `type 0x${(type & 0xffff).toString(16)}`})` : `type 0x${type.toString(16)}`)

/** Compressed names store one byte per character, for characters up to U+00FF. */
const narrow = bytes => { let out = ''; for (const byte of bytes) out += String.fromCharCode(byte); return out }
const shown = name => name || '(default)'
/** Record ids must survive the reference syntax: "/" separates key and value, "#" starts a record, ":/" enters a container. */
const encoded = name => name.replace(/[%#/\u007f]|\p{Cc}|^\s|\s$/gu, letter => encodeURIComponent(letter))
const keyId = path => encoded(path).replace(/:$/, '%3A')

/** `{ text, number, opaque }` for display. `opaque` text says little without its explanation. Strings end at the first NUL, as Windows programs read them. */
function textOf(type, data) {
  const kind = isProperty(type) ? PROPERTIES[type & 0xffff] : TYPES[type], count = data.length
  const wide = () => { const whole = text16(data), end = whole.indexOf('\0'); return end < 0 ? whole : whole.slice(0, end) }
  const list = () => text16(data).replace(/\0+$/, '').split('\0').join(' | ')
  switch (kind) {
    case 'REG_SZ': case 'REG_EXPAND_SZ': case 'REG_LINK': case 'string': return { text: wide(), number: null }
    case 'REG_MULTI_SZ': case 'string list': return { text: list(), number: null }
    case 'REG_DWORD': case 'uint32': if (count >= 4) return { text: String(u32(data, 0)), number: u32(data, 0) }; break
    case 'REG_DWORD_BIG_ENDIAN': if (count >= 4) return { text: String(be32(data, 0)), number: be32(data, 0) }; break
    case 'REG_QWORD': case 'uint64': if (count >= 8) return { text: String(u64(data, 0)), number: Number(u64(data, 0)) }; break
    case 'byte': case 'boolean': if (count) return { text: kind === 'byte' ? String(data[0]) : String(data[0] !== 0), number: data[0] }; break
    case 'GUID': if (count >= 16) return { text: `{${guid(data, 0)}}`, number: null }; break
    case 'FILETIME': if (count >= 8) return { text: fromFiletime(u64(data, 0))?.iso ?? '0', number: null, opaque: true }; break
  }
  return { text: count ? `${hex(data.subarray(0, 64), ' ')}${count > 64 ? ` … (${count} bytes)` : ''}` : '', number: null, opaque: true }
}

export class Hive {
  constructor(bytes) {
    need(bytes, 0, 512, 'registry header')
    if (!isAscii(bytes, 0, 'regf')) throw new FormatError('This is not a registry hive: it does not start with "regf"')
    const major = u32(bytes, 20), minor = u32(bytes, 24), fileType = u32(bytes, 28), size = u32(bytes, 40)
    if (fileType === 1 || fileType === 2 || fileType === 6) throw new FormatError('This is a registry transaction log, not a hive. It holds changes for the hive with the same name')
    if (major !== 1 || minor < 2 || minor > 6) throw new FormatError(`Registry format ${major}.${minor} is not supported. This reader knows 1.2 to 1.6`)
    Object.assign(this, { b: bytes, minor, warnings: [], name: text16(bytes.subarray(48, 112)).split('\0')[0], written: fromFiletime(u64(bytes, 12)), end: Math.min(bytes.length, BASE + size), format: `${major}.${minor}`, dirty: u32(bytes, 4) !== u32(bytes, 8) })
    let sum = 0
    for (let at = 0; at < 508; at += 4) sum ^= u32(bytes, at)
    sum >>>= 0
    const intact = (sum === 0 ? 1 : sum === 0xffffffff ? 0xfffffffe : sum) === u32(bytes, 508)
    if (!intact) {
      this.end = BASE + Math.max(0, Math.floor((bytes.length - BASE) / 4096) * 4096)
      this.warnings.push('The header checksum is wrong: the first 508 bytes were changed or damaged. The size in the header is not used.')
    }
    if (this.dirty) this.warnings.push(`The two sequence numbers differ (${u32(bytes, 4)} and ${u32(bytes, 8)}): the last changes are still in the transaction logs (.LOG1, .LOG2). This view shows the hive without them.`)
    if (intact && BASE + size > bytes.length) this.warnings.push(`The header announces ${size} bytes of data, but the file holds only ${Math.max(0, bytes.length - BASE)}. Keys in the missing part cannot be shown.`)
    this.root = this.key(u32(bytes, 36))
    if (!this.root) throw new FormatError('The root key of this hive is missing or damaged')
    this.index()
  }

  /** The cell at an offset, or null when none can be there. `free` cells are not in use. */
  cell(offset) {
    const at = BASE + offset
    if (offset < 32 || offset % 8 || at + 8 > this.end) return null
    const stated = i32(this.b, at), size = Math.abs(stated)
    return size < 8 || at + size > this.end ? null : { at: at + 4, size: size - 4, free: stated > 0 }
  }
  key(offset) { const cell = this.cell(offset); return cell ? this.keyAt(cell.at, cell.size, offset) : null }
  keyAt(at, size, offset) {
    const { b } = this
    if (size < 76 || !isAscii(b, at, 'nk')) return null
    const flags = u16(b, at + 2), length = u16(b, at + 72)
    if (76 + length > size) return null
    const raw = b.subarray(at + 76, at + 76 + length)
    return { offset, name: flags & 0x20 ? narrow(raw) : text16(raw), flags, written: fromFiletime(u64(b, at + 4)), parentOffset: u32(b, at + 16), childCount: u32(b, at + 20), childList: u32(b, at + 28), valueCount: u32(b, at + 36), valueList: u32(b, at + 40), children: [], removed: [], deleted: false }
  }
  value(offset) { const cell = this.cell(offset); return cell ? this.valueAt(cell.at, cell.size, offset) : null }
  valueAt(at, size, offset) {
    const { b } = this
    if (size < 20 || !isAscii(b, at, 'vk')) return null
    const length = u16(b, at + 2), stated = u32(b, at + 4), flags = u16(b, at + 16)
    if (20 + length > size) return null
    const raw = b.subarray(at + 20, at + 20 + length)
    return { offset, at, name: flags & 1 ? narrow(raw) : text16(raw), type: u32(b, at + 12), size: stated & 0x7fffffff, inline: stated > 0x7fffffff, dataOffset: u32(b, at + 8), flags, deleted: false }
  }

  /** Offsets in a subkey list: "lf" and "lh" pair them with a hash, "li" stores them alone, "ri" points to more lists. */
  listed(offset, seen = new Set()) {
    const cell = this.cell(offset), { b } = this
    if (!cell || cell.size < 4 || seen.has(offset)) return []
    seen.add(offset)
    const kind = String.fromCharCode(b[cell.at], b[cell.at + 1]), step = kind === 'lf' || kind === 'lh' ? 8 : kind === 'li' || kind === 'ri' ? 4 : 0
    if (!step) return []
    const count = Math.min(u16(b, cell.at + 2), Math.floor((cell.size - 4) / step)), out = []
    for (let i = 0; i < count; i++) { const next = u32(b, cell.at + 4 + i * step); if (kind === 'ri') { for (const inner of this.listed(next, seen)) out.push(inner) } else out.push(next) }
    return out
  }
  /** Builds the key tree. A key cell can be claimed once, so damaged lists cannot make a loop. */
  index() {
    const byOffset = this.byOffset = new Map([[this.root.offset, this.root]]), stack = [this.root]
    this.keys = []; this.byPath = new Map(); this.root.path = ''; this.root.parent = null
    let lost = 0
    while (stack.length) {
      const key = stack.pop()
      this.keys.push(key); this.byPath.set(key.path.toLowerCase(), key)
      const offsets = key.childCount ? this.listed(key.childList) : []
      for (const offset of offsets) {
        const child = byOffset.has(offset) ? null : this.key(offset)
        if (!child) { lost++; continue }
        byOffset.set(offset, child); child.parent = key; child.path = key.path ? `${key.path}\\${child.name}` : child.name; key.children.push(child)
      }
      lost += Math.max(0, Math.min(key.childCount, 1e6) - offsets.length)
      for (let i = key.children.length - 1; i >= 0; i--) stack.push(key.children[i])
    }
    if (lost) this.warnings.push(`${lost} subkey${lost === 1 ? '' : 's'} could not be read: the list or the key cell is damaged.`)
  }

  /** Live values of a key. */
  values(key) {
    if (key.values) return key.values
    const list = key.valueCount ? this.cell(key.valueList) : null, out = key.values = []
    if (key.deleted) return out
    const count = list ? Math.min(key.valueCount, Math.floor(list.size / 4)) : 0
    for (let i = 0; i < count; i++) { const value = this.value(u32(this.b, list.at + i * 4)); if (value) out.push(value) }
    if (out.length < key.valueCount) this.warnings.push(`${key.valueCount - out.length} value${key.valueCount - out.length === 1 ? '' : 's'} of the key ${key.path || '(root)'} could not be read.`)
    return out
  }

  /**
   * `{ data, note, at, parts }`: data of a value, where its first byte lies in the file, and the number of cells that hold it.
   * Small data sits in the value itself, data above 16,344 bytes in several cells that a "db" record lists.
   */
  data(value) {
    if (value.result) return value.result
    const done = (data, note = '', at = null, parts = 1) => value.result = { data, note, at, parts }
    const { b } = this, { size, dataOffset } = value
    if (value.inline || !size) return done(b.subarray(value.at + 8, value.at + 8 + Math.min(4, size)), '', size ? value.at + 8 : null)
    if (value.deleted && !this.isFree(dataOffset)) return done(NONE, `The ${size} bytes of data are lost: their cell is in use again`)
    const cell = value.deleted ? this.oldCell(dataOffset) : this.cell(dataOffset)
    if (!cell) return done(NONE, 'The data cell is missing or damaged')
    if (size > BIG && this.minor >= 4 && isAscii(b, cell.at, 'db') && cell.size >= 8) {
      const count = u16(b, cell.at + 2), list = this.cell(u32(b, cell.at + 4)), parts = [], seen = new Set()
      let left = size, at = null
      for (let i = 0; list && i < Math.min(count, Math.floor(list.size / 4)) && left > 0; i++) {
        const offset = u32(b, list.at + i * 4), part = seen.has(offset) ? null : this.cell(offset)
        if (!part) break
        seen.add(offset); at ??= part.at
        const take = Math.min(left, BIG, part.size); parts.push(b.subarray(part.at, part.at + take)); left -= take
      }
      return done(concat(parts), left ? `${left} of ${size} bytes are missing` : '', at, parts.length)
    }
    return done(b.subarray(cell.at, cell.at + Math.min(size, cell.size)), size > cell.size ? `Only ${cell.size} of ${size} bytes are left` : '', cell.at)
  }

  /** Free areas of all bins, sorted. Windows joins neighbouring free cells, so old cells sit inside larger free ones. */
  freeAreas() {
    if (this.areas) return this.areas
    const { b, end } = this, areas = this.areas = []
    let damaged = 0
    for (let bin = BASE; bin + 32 <= end;) {
      const size = isAscii(b, bin, 'hbin') ? u32(b, bin + 8) : 0
      if (size < 4096 || size % 4096 || bin + size > end) { damaged++; bin += 4096; continue }
      for (let at = bin + 32; at + 4 <= bin + size;) {
        const stated = i32(b, at), length = Math.abs(stated)
        if (length < 8 || length % 8 || at + length > bin + size) { damaged++; break }
        if (stated > 0) areas.push({ from: at - BASE, to: at - BASE + length })
        at += length
      }
      bin += size
    }
    if (damaged) this.warnings.push(`${damaged} bin${damaged === 1 ? ' has' : 's have'} a damaged structure; the search for deleted keys skips the rest of ${damaged === 1 ? 'it' : 'them'}.`)
    return areas
  }
  area(offset) {
    const areas = this.freeAreas()
    let low = 0, high = areas.length - 1
    while (low <= high) { const middle = (low + high) >> 1, item = areas[middle]; if (offset < item.from) high = middle - 1; else if (offset >= item.to) low = middle + 1; else return item }
    return null
  }
  isFree(offset) { return offset % 8 === 0 && this.area(offset) !== null }
  /** A cell that was freed: its old size is still in front of it, or the size of the joined free area is. */
  oldCell(offset) {
    const area = this.area(offset)
    if (!area || offset + 8 > area.to) return null
    const old = Math.abs(i32(this.b, BASE + offset)), room = area.to - offset
    return { at: BASE + offset + 4, size: (old >= 8 && old % 8 === 0 && old <= room ? old : room) - 4, free: true }
  }

  /** Deleted keys and values. A deleted value belongs to a live key when an unused slot of its value list still names it. */
  recover() {
    if (this.recovered) return this.recovered
    const { b } = this, keys = new Map(), values = new Map(), clean = name => !/\p{Cc}|\uFFFD/u.test(name)
    for (const { from, to } of this.freeAreas()) {
      for (let offset = from; offset + 24 <= to; offset += 8) {
        const at = BASE + offset + 4, first = b[at], second = b[at + 1]
        if (second !== 0x6b || (first !== 0x6e && first !== 0x76)) continue
        const cell = this.oldCell(offset)
        if (first === 0x6e) { const key = this.keyAt(at, cell.size, offset); if (key?.name && clean(key.name) && !key.name.includes('\\') && plausibleFiletime(b, at + 4) !== null) keys.set(offset, Object.assign(key, { deleted: true, values: [] })) }
        else { const value = this.valueAt(at, cell.size, offset); if (value && clean(value.name) && value.flags <= 1 && (value.type < 12 || isProperty(value.type)) && (value.inline ? value.size <= 4 : !value.size || value.dataOffset + 8 <= this.end - BASE)) values.set(offset, Object.assign(value, { deleted: true })) }
      }
    }
    const path = (key, depth = 0) => {
      if (key.path !== undefined) return key.path
      const parent = this.byOffset.get(key.parentOffset) ?? (depth < 64 ? keys.get(key.parentOffset) : null)
      if (!parent || parent === key) { key.parent = null; return key.path = `?\\${key.name}` }
      const above = path(parent, depth + 1); key.parent = parent
      return key.path = above ? `${above}\\${key.name}` : key.name
    }
    for (const key of keys.values()) path(key)
    for (const key of keys.values()) if (key.parent) key.parent.children.push(key)
    const claim = (key, at, from, to) => { for (let i = from; i < to; i++) { const value = values.get(u32(b, at + i * 4)); if (value && !value.owner) { value.owner = key; if (key.deleted) key.values.push(value); else key.removed.push(value) } } }
    for (const key of keys.values()) { const list = key.valueCount && this.isFree(key.valueList) ? this.oldCell(key.valueList) : null; if (list) claim(key, list.at, 0, Math.min(key.valueCount, Math.floor(list.size / 4))) }
    if (values.size) for (const key of this.keys) { const list = key.valueCount ? this.cell(key.valueList) : null; if (list) claim(key, list.at, key.valueCount, Math.floor(list.size / 4)) }
    const all = [...keys.values()].sort((x, y) => x.path < y.path ? -1 : x.path > y.path ? 1 : x.offset - y.offset), orphans = [...values.values()].filter(value => !value.owner), adrift = all.filter(key => !key.parent)
    // A place in the tree for items whose key is gone, so the viewer can reach them.
    if (orphans.length || adrift.length) this.lost = { name: '(key unknown)', path: '?', id: 'deleted/?', written: null, deleted: true, children: adrift, values: [], removed: orphans }
    return this.recovered = { keys: all, orphans }
  }

  /** Gives every key and value its record id. Ids are stable for one file, and the table and the tree share them. */
  identify() {
    if (this.records) return this.records
    const records = this.records = new Map()
    const claim = (id, item, offset) => { const free = records.has(id) ? `${id}@0x${(BASE + offset).toString(16)}` : id; item.id = free; records.set(free, item) }
    const own = (prefix, key, values) => { for (const value of values) { value.key = key; claim(`${prefix}/${keyId(key.path)}/${encoded(shown(value.name))}`, value, value.offset) } }
    for (const key of this.keys) { claim(`key/${keyId(key.path)}`, key, key.offset); own('key', key, this.values(key)) }
    const { keys, orphans } = this.recover()
    for (const key of this.keys) own('deleted', key, key.removed)
    for (const key of keys) { claim(`deleted/${keyId(key.path)}`, key, key.offset); own('deleted', key, key.values) }
    for (const value of orphans) { value.key = null; claim(`deleted/?/${encoded(shown(value.name))}`, value, value.offset) }
    if (this.lost) records.set(this.lost.id, this.lost)
    return records
  }

  /** Everything the table and the viewer show about one value. */
  describe(value) {
    const { data, note } = this.data(value), key = value.key, { text, number, opaque = false } = textOf(value.type, data)
    const sibling = name => { const other = key && [...this.values(key), ...key.removed].find(item => item !== value && item.name.toLowerCase() === name.toLowerCase()); if (!other) return null; const bytes = this.data(other).data; return { name: other.name, data: bytes, ...textOf(other.type, bytes) } }
    const decoded = key ? decodeValue(key.path, { name: value.name, data, text, number }, sibling) : null
    const hidden = /^REG_(?:EXPAND_)?SZ$/.test(TYPES[value.type] ?? '') ? data.subarray(text.length * 2 + 2) : NONE
    return { name: shown(value.name), type: typeName(value.type), text, opaque, data, decoded: decoded?.text ?? '', stamp: decoded?.stamp ?? null, kind: decoded?.kind ?? 'Registry value', note: note || (hidden.length && !isZero(hidden) ? `${hidden.length} more bytes follow the end of the string; Windows does not show them` : '') }
  }
}

/** The usual file name of a hive, guessed from the keys below its root, or else taken from the path that the header stores. */
export function hiveKind(root, stored = '') {
  const last = stored.split('\\').at(-1).toUpperCase(), has = name => root.children.some(key => !key.deleted && key.name.toLowerCase() === name)
  return has('select') && root.children.some(key => /^ControlSet\d/i.test(key.name)) ? 'SYSTEM' : has('microsoft') && (has('classes') || has('wow6432node') || has('policies')) ? 'SOFTWARE' : has('sam') ? 'SAM' : has('policy') ? 'SECURITY' : has('root') ? 'Amcache.hve' : has('local settings') ? 'UsrClass.dat' : has('software') ? 'NTUSER.DAT' : has('objects') ? 'BCD' : ['SOFTWARE', 'SYSTEM', 'SAM', 'SECURITY', 'DEFAULT', 'NTUSER.DAT'].includes(last) ? last : 'unknown'
}
const removedNote = value => value.key && !value.key.deleted ? 'deleted value of a key that still exists' : value.key ? 'value of a deleted key' : 'deleted value, key unknown'
const placeOf = key => key ? key.path || `(root) ${key.name}` : '?'
/** Long strings are cut in the table and in the viewer. The raw bytes show all of them, and a search looks at the whole text. */
const TEXT = 16384
const clipped = text => text.length > TEXT ? `${text.slice(0, TEXT)}… (${text.length} characters, cut here)` : text

/** The table row of a key. The registry view shows the same event for it, so both make the same timeline entry. */
export function keyRow(key) {
  const decoded = decodeKey(key.path), path = placeOf(key)
  return {
    id: key.id, cells: { Key: path, Value: '', Type: '', Data: '', Decoded: decoded, ...(key.deleted ? { Recovered: 'deleted key' } : {}) }, stamp: key.written, kind: key.deleted ? 'Deleted key last written' : 'Key last written',
    text: `${key.deleted ? 'Deleted registry' : 'Registry'} key ${path}${decoded ? ` (${decoded})` : ''}`, ...(key.deleted ? { recovered: true } : {}),
  }
}
export function valueRow(hive, value) {
  const { name, type, opaque, decoded, stamp, kind, note, ...rest } = hive.describe(value), text = clipped(rest.text), path = placeOf(value.key), place = `${value.deleted ? 'Deleted value ' : ''}${path}\\${name}`
  return {
    id: value.id, cells: { Key: path, Value: name, Type: type, Data: text, Decoded: decoded || note, ...(value.deleted ? { Recovered: removedNote(value) } : {}) }, stamp, kind: value.deleted ? `${kind} (deleted)` : kind,
    text: `${opaque && decoded ? `${decoded} (${place})` : `${place} = ${text}${decoded ? ` (${decoded})` : ''}`}${note ? ` [${note}]` : ''}`, ...(value.deleted ? { recovered: true } : {}),
  }
}

export function readRegf(bytes) {
  const hive = new Hive(bytes), rows = [], warnings = []
  hive.identify()
  const { keys, orphans } = hive.recover(), deleted = keys.length > 0 || orphans.length > 0 || hive.keys.some(key => key.removed.length)
  let total = 0, values = 0, gone = 0
  const push = make => { if (total++ < LIMITS.records) rows.push(make()) }
  const add = list => { for (const value of list) push(() => valueRow(hive, value)); return list.length }
  for (const key of hive.keys) { push(() => keyRow(key)); values += add(hive.values(key)); gone += add(key.removed) }
  for (const key of keys) { push(() => keyRow(key)); gone += add(key.values) }
  gone += add(orphans)
  warnings.push(...hive.warnings)
  if (deleted) warnings.push(`${keys.length} deleted key${keys.length === 1 ? '' : 's'} and ${gone} deleted value${gone === 1 ? '' : 's'} were found in free cells. The hive stores no deletion time, and Windows can reuse free cells at any moment.`)
  if (total > rows.length) warnings.push(`This hive has ${total} rows; only the first ${rows.length} are shown here. The registry view reaches every key.`)
  return {
    title: 'Registry hive', info: { Hive: hiveKind(hive.root, hive.name), 'Stored path': hive.name, 'Format version': hive.format, 'Last written': hive.written?.iso ?? '', Keys: hive.keys.length, Values: values, 'Deleted keys': keys.length, 'Deleted values': gone, 'Unfinished changes': hive.dirty ? 'yes' : 'no' },
    columns: ['Key', 'Value', 'Type', 'Data', 'Decoded', ...(deleted ? ['Recovered'] : [])], rows, warnings,
  }
}

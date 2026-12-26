/**
 * Property lists in their XML and binary forms, objects stored inside them by Apple's NSKeyedArchiver, and Android
 * preference files. All of them become the same tree of typed nodes, which is shown as one row per value.
 *
 * Not read: the old text form (`{ key = value; }`), binary versions other than `bplist00`, and classes of an archive that
 * keep their content in a private form. Those stay visible with the fields as stored.
 */
import { FormatError, be64, bef32, bef64, hex, isAscii, need, slice, text, u8, uuid } from '../bytes.js'
import { fromBase64 } from '../decode.js'
import { LIMITS } from '../limits.js'
import { fromCocoa, fromIso, isoFromMs } from '../time.js'
import { innerText, parseXml } from '../xml.js'
import { exact, idPart } from './apps-sqlite.js'
import { guessUnit, stampOf } from './apps-time.js'

const MAX_DEPTH = 64, MAX_NODES = LIMITS.records, SHOWN_BYTES = 48, NESTED = 3
const utf16be = new TextDecoder('utf-16be', { ignoreBOM: true })
/** `{ type, value }`: dict values are `[key, node]` pairs in stored order, dates are stamps, data is bytes. */
const node = (type, value = null, extra = null) => ({ type, value, ...extra })
/** Shared objects can multiply without end when they are unfolded, so every tree counts its nodes. */
function budget(warnings) {
  let left = MAX_NODES
  return () => { if (left-- > 0) return true; if (left === -1) warnings.push(`Only the first ${MAX_NODES} values were read`); return false }
}
/** 2001-01-01 itself is a valid date in a property list, although it often means "not set" elsewhere. */
const cocoaDate = value => Number.isFinite(value) ? fromCocoa(value) ?? { ms: 978307200000, iso: isoFromMs(978307200000), raw: String(value), source: 'Mac absolute seconds since 2001', zone: 'utc' } : null

const isBinaryPlist = b => isAscii(b, 0, 'bplist00')
function parseBinaryPlist(b, warnings = []) {
  if (!isBinaryPlist(b)) throw new FormatError(isAscii(b, 0, 'bplist') ? `Binary property list version ${text(b.subarray(6, 8))} is not supported` : 'Not a binary property list')
  need(b, 0, 41, 'binary property list')
  const trailer = b.length - 32, offsetSize = b[trailer + 6], refSize = b[trailer + 7], count = Number(be64(b, trailer + 8)), top = Number(be64(b, trailer + 16)), table = Number(be64(b, trailer + 24))
  if (offsetSize < 1 || offsetSize > 8 || refSize < 1 || refSize > 8 || count < 1 || top >= count || table < 9 || table + count * offsetSize > trailer) throw new FormatError('The trailer of the binary property list is damaged')
  const uint = (at, size) => { need(b, at, size); let value = 0; for (let i = 0; i < size; i++) value = value * 256 + b[at + i]; return value }
  const spend = budget(warnings), open = new Set()
  const read = (index, depth) => {
    if (index >= count) throw new FormatError(`Binary property list object ${index} does not exist`)
    if (open.has(index)) throw new FormatError(`Binary property list object ${index} contains itself`)
    if (depth > MAX_DEPTH) throw new FormatError('Property list is nested too deeply')
    if (!spend()) return node('skipped')
    const at = uint(table + index * offsetSize, offsetSize)
    if (at < 8 || at >= table) throw new FormatError(`Binary property list object ${index} lies outside the object area`)
    const marker = b[at], kind = marker >> 4, low = marker & 15
    let start = at + 1, size = low
    if (low === 15 && kind >= 4 && kind !== 8) {
      const length = u8(b, start), bytes = 1 << (length & 15)
      if (length >> 4 !== 1 || bytes > 8) throw new FormatError(`Binary property list object ${index} has a damaged length`)
      size = uint(start + 1, bytes); start += 1 + bytes
    }
    const refs = (from, amount) => { need(b, from, amount * refSize, 'property list references'); return Array.from({ length: amount }, (_, i) => uint(from + i * refSize, refSize)) }
    const inside = run => { open.add(index); try { return run() } finally { open.delete(index) } }
    if (kind === 0 && low === 0) return node('null')
    if (kind === 0 && (low === 8 || low === 9)) return node('boolean', low === 9)
    if (kind === 1 && low <= 4) {
      const bytes = 1 << low
      // One, two and four bytes are unsigned, eight are signed; sixteen hold unsigned 64-bit values.
      if (bytes < 8) return node('integer', uint(start, bytes))
      const value = bytes === 8 ? BigInt.asIntN(64, be64(b, start)) : BigInt.asIntN(128, (be64(b, start) << 64n) | be64(b, start + 8))
      return node('integer', exact(value))
    }
    if (kind === 2 && (low === 2 || low === 3)) return node('real', low === 2 ? bef32(b, start) : bef64(b, start))
    if (kind === 3 && low === 3) return node('date', cocoaDate(bef64(b, start)))
    if (kind === 4) return node('data', slice(b, start, size, 'property list data').slice())
    if (kind === 5 || kind === 7) return node('string', text(slice(b, start, size, 'property list text')))
    if (kind === 6) return node('string', utf16be.decode(slice(b, start, size * 2, 'property list text')))
    if (kind === 8) return node('uid', uint(start, low + 1))
    if (kind === 10 || kind === 11 || kind === 12) return inside(() => node(kind === 10 ? 'array' : 'set', refs(start, size).map(item => read(item, depth + 1))))
    if (kind === 13) return inside(() => {
      const keys = refs(start, size), values = refs(start + size * refSize, size)
      return node('dict', keys.map((key, i) => { const name = read(key, depth + 1); return [name.type === 'string' ? name.value : valueText(name), read(values[i], depth + 1)] }))
    })
    throw new FormatError(`Binary property list object ${index} has the unknown type 0x${marker.toString(16)}`)
  }
  return read(top, 0)
}

/** The XML helper throws a RangeError for character numbers that do not exist; that is damage, not a program error. */
function xmlRoot(source) {
  try { return parseXml(source.replace(/^\uFEFF/, '').trim()) } catch (error) { if (error instanceof RangeError) throw new FormatError('XML contains a character number that does not exist'); throw error }
}
function wholeNumber(value, what) {
  const clean = value.trim(), hexadecimal = /^([+-]?)(0x[0-9a-f]+)$/i.exec(clean)
  if (hexadecimal) return exact(BigInt(hexadecimal[2]) * (hexadecimal[1] === '-' ? -1n : 1n))
  if (!/^[+-]?\d{1,40}$/.test(clean)) throw new FormatError(`${what} "${clean.slice(0, 40)}" is not a whole number`)
  return exact(BigInt(clean.replace(/^\+/, '')))
}
function parseXmlPlist(source, warnings = []) {
  const root = xmlRoot(source), spend = budget(warnings)
  if (root.name !== 'plist' || root.children.length !== 1) throw new FormatError('Not an XML property list with one value')
  const read = (item, depth) => {
    if (depth > MAX_DEPTH) throw new FormatError('Property list is nested too deeply')
    if (!spend()) return node('skipped')
    if (item.name === 'dict') {
      const pairs = []
      for (let i = 0; i < item.children.length; i += 2) {
        if (item.children[i].name !== 'key' || !item.children[i + 1]) throw new FormatError('A dictionary of the property list has a value without a key')
        pairs.push([innerText(item.children[i]), read(item.children[i + 1], depth + 1)])
      }
      return pairs.length === 1 && pairs[0][0] === 'CF$UID' && pairs[0][1].type === 'integer' ? node('uid', Number(pairs[0][1].value)) : node('dict', pairs)
    }
    if (item.name === 'array') return node('array', item.children.map(child => read(child, depth + 1)))
    const content = innerText(item)
    if (item.name === 'string') return node('string', content)
    if (item.name === 'integer') return node('integer', wholeNumber(content, 'Property list integer'))
    if (item.name === 'real') return node('real', /^[+-]?inf/i.test(content.trim()) ? (content.trim()[0] === '-' ? -Infinity : Infinity) : Number(content))
    if (item.name === 'true' || item.name === 'false') return node('boolean', item.name === 'true')
    if (item.name === 'date') { const stamp = fromIso(content); if (!stamp) throw new FormatError(`Property list date "${content.slice(0, 40)}" is not valid`); return node('date', stamp) }
    if (item.name === 'data') return node('data', fromBase64(content))
    throw new FormatError(`Property lists have no element <${item.name}>`)
  }
  return read(root.children[0], 0)
}

/** Android `shared_prefs/*.xml`: a flat map of typed values. */
function parsePreferences(source, warnings = []) {
  const root = xmlRoot(source), spend = budget(warnings)
  if (root.name !== 'map') throw new FormatError('Not an Android preference file')
  const read = item => {
    if (item.name === 'string') return node('string', innerText(item))
    if (item.name === 'int' || item.name === 'long') return node('integer', wholeNumber(item.attributes.value ?? '', `Preference ${item.name}`))
    if (item.name === 'float' || item.name === 'double') return node('real', Number(item.attributes.value))
    if (item.name === 'boolean') return node('boolean', item.attributes.value === 'true')
    if (item.name === 'set' || item.name === 'list') return node(item.name === 'set' ? 'set' : 'array', item.children.map(read))
    if (item.name === 'map') return node('dict', item.children.map(child => [child.attributes.name ?? '', read(child)]))
    if (item.name === 'null') return node('null')
    throw new FormatError(`Android preferences have no element <${item.name}>`)
  }
  return node('dict', root.children.flatMap(child => spend() ? [[child.attributes.name ?? '', read(child)]] : []))
}

// -- keyed archives ------------------------------------------------------------------------------------------------------
const field = (item, name) => item?.type === 'dict' ? item.value.find(([key]) => key === name)?.[1] : undefined
const isArchive = root => field(root, '$archiver')?.type === 'string' && field(root, '$objects')?.type === 'array' && field(root, '$top')?.type === 'dict'
const LISTS = /^NS(?:Mutable)?(?:Array|Set|OrderedSet|CountedSet)$/, SETS = /Set$/

/**
 * Replaces the object numbers of an archive with the objects. Foundation classes become plain values, other classes a
 * dictionary marked with their class name. An object that contains itself ends in a `reference` node.
 */
function unwrapArchive(root, warnings = []) {
  const objects = field(root, '$objects').value, spend = budget(warnings), open = new Set(), classes = new Set()
  const classOf = item => { const id = field(item, '$class'), name = id?.type === 'uid' ? field(objects[id.value], '$classname') : null; return name?.type === 'string' ? name.value : null }
  const follow = (item, depth) => {
    if (depth > MAX_DEPTH) throw new FormatError('The archive is nested too deeply')
    if (!spend()) return node('skipped')
    if (item === undefined) return node('null')
    if (item.type === 'array' || item.type === 'set') return node(item.type, item.value.map(child => follow(child, depth + 1)))
    if (item.type === 'dict') return convert(item, depth)
    if (item.type !== 'uid') return item
    const target = objects[item.value]
    if (!target) throw new FormatError(`The archive refers to object ${item.value}, which does not exist`)
    if (target.type === 'string' && target.value === '$null') return node('null')
    if (open.has(item.value)) return node('reference', item.value)
    open.add(item.value)
    try { return follow(target, depth + 1) } finally { open.delete(item.value) }
  }
  const convert = (item, depth) => {
    const name = classOf(item), get = key => field(item, key), items = key => get(key)?.type === 'array' ? get(key).value.map(child => follow(child, depth + 1)) : null
    if (name) classes.add(name)
    if (name && LISTS.test(name) && items('NS.objects')) return node(SETS.test(name) ? 'set' : 'array', items('NS.objects'))
    if (/^NS(?:Mutable)?Dictionary$/.test(name ?? '') && items('NS.keys') && items('NS.objects')) { const values = items('NS.objects'); return node('dict', items('NS.keys').map((key, i) => [valueText(key), values[i] ?? node('null')])) }
    if (/^NS(?:Mutable)?String$/.test(name ?? '') && get('NS.string')) return follow(get('NS.string'), depth + 1)
    if (/^NS(?:Mutable)?Data$/.test(name ?? '') && get('NS.data')) return follow(get('NS.data'), depth + 1)
    if (name === 'NSDate' && typeof get('NS.time')?.value === 'number') return node('date', cocoaDate(get('NS.time').value))
    if (name === 'NSURL' && get('NS.relative')) { const base = follow(get('NS.base'), depth + 1), relative = follow(get('NS.relative'), depth + 1); return node('string', `${base.type === 'string' ? base.value : ''}${relative.value ?? ''}`) }
    if (name === 'NSUUID' && get('NS.uuidbytes')?.type === 'data' && get('NS.uuidbytes').value.length === 16) return node('string', uuid(get('NS.uuidbytes').value, 0).toUpperCase())
    if (name === 'NSNull') return node('null')
    return node('dict', item.value.filter(([key]) => key !== '$class').map(([key, child]) => [key, follow(child, depth + 1)]), name && { class: name })
  }
  const top = field(root, '$top').value
  const value = top.length === 1 && top[0][0] === 'root' ? follow(top[0][1], 0) : node('dict', top.map(([key, child]) => [key, follow(child, 0)]))
  return { root: value, archiver: field(root, '$archiver').value, classes: [...classes] }
}

/** Reads either form; an archive is unwrapped unless `raw` is set. `{ root, format, archiver, classes, warnings }`. */
export function readPlist(bytes, { raw = false } = {}) {
  const warnings = [], binary = isAscii(bytes, 0, 'bplist'), root = binary ? parseBinaryPlist(bytes, warnings) : parseXmlPlist(text(bytes), warnings), format = binary ? 'binary' : 'XML'
  if (raw || !isArchive(root)) return { root, format, archiver: null, classes: [], warnings }
  return { ...unwrapArchive(root, warnings), format, warnings }
}

// -- display ---------------------------------------------------------------------------------------------------------------
const bytesText = bytes => `${bytes.length} bytes${bytes.length ? `: ${hex(bytes.subarray(0, SHOWN_BYTES))}${bytes.length > SHOWN_BYTES ? '…' : ''}` : ''}`
function valueText({ type, value }) {
  if (type === 'data') return bytesText(value)
  if (type === 'date') return value?.iso ?? 'not a valid date'
  if (type === 'uid') return `object ${value}`
  if (type === 'reference') return `object ${value}, which contains this one`
  if (type === 'array' || type === 'set') return `${value.length} items`
  if (type === 'dict') return `${value.length} keys`
  if (type === 'real') return Number.isInteger(value) && Math.abs(value) < 1e15 ? value.toFixed(1) : String(value)
  return type === 'null' || type === 'skipped' ? type : String(value)
}
/** A nested value for results: text, safe numbers, booleans, null, lists and objects. Data becomes `{ bytes, hex }`. */
export function jsonOf(item) {
  const { type, value } = item
  if (type === 'dict') return Object.fromEntries([...(item.class ? [['$class', item.class]] : []), ...value.map(([key, child]) => [key, jsonOf(child)])])
  if (type === 'array' || type === 'set') return value.map(jsonOf)
  if (type === 'data') return { bytes: value.length, hex: hex(value.subarray(0, 1024)) }
  if (type === 'integer') return typeof value === 'bigint' ? value.toString() : value
  if (type === 'real') return Number.isFinite(value) ? value : String(value)
  if (type === 'date') return value?.iso ?? null
  if (type === 'uid' || type === 'reference') return { [type]: value }
  return type === 'null' || type === 'skipped' ? null : value
}

const TYPE_NAMES = { dict: 'dictionary', integer: 'integer', real: 'real number', uid: 'object number', skipped: 'not read' }
/**
 * One row per value. `id` is `key/` and the escaped path; list items use their position. A property list inside a data
 * value is opened too, below the step `(plist)`.
 */
function flatten(root, warnings) {
  const rows = []
  const add = (path, item, extra) => {
    const key = path.map(part => part.label).join('/') || '(root)', name = path.at(-1)?.label ?? '', known = item.type === 'date' ? item.value : null
    const unit = known || (item.type !== 'integer' && item.type !== 'real') ? null : guessUnit(name, [item.value]), assumed = unit ? stampOf(item.value, unit, name) : null
    const value = valueText(item), cells = { key, type: item.class ? `${item.class} object` : TYPE_NAMES[item.type] ?? item.type, value: extra ? `${value} (${extra})` : value }
    if (assumed) cells.time = `${assumed.iso} if the unit is ${assumed.source.split(': ').pop()}`
    rows.push({ id: `key/${path.map(part => part.id).join('/')}`, cells, stamp: known ? { ...known, source: `${key}: ${known.source}` } : assumed, kind: known ? 'Date in a property list' : assumed ? 'Time value (unit assumed)' : 'Stored value', text: `${key} = ${value}` })
  }
  const visit = (item, path, depth) => {
    if (rows.length >= LIMITS.records) return
    if (item.type === 'dict' || item.type === 'array' || item.type === 'set') {
      if (!item.value.length || item.class) add(path, item, null)
      const children = item.type === 'dict' ? item.value : item.value.map((child, i) => [i, child]), used = new Map()
      for (const [key, child] of children) {
        // A damaged or hand-made file can repeat a key; the second one gets a counter so that its reference stays unique.
        const label = String(key), seen = used.get(label) ?? 0
        used.set(label, seen + 1)
        visit(child, [...path, { label, id: `${idPart(label)}${seen ? `~${seen + 1}` : ''}` }], depth)
      }
      return
    }
    let inner = null
    if (item.type === 'data' && depth < NESTED && isBinaryPlist(item.value)) { try { inner = readPlist(item.value) } catch (error) { if (!(error instanceof FormatError)) throw error } }
    add(path, item, inner ? `contains a ${inner.archiver ? 'keyed archive' : 'property list'}` : null)
    if (inner) { warnings.push(...inner.warnings); visit(inner.root, [...path, { label: '(plist)', id: '(plist)' }], depth + 1) }
  }
  visit(root, [], 0)
  if (rows.length >= LIMITS.records) warnings.push(`Only the first ${LIMITS.records} values are listed`)
  return rows
}
function view(title, info, { root, warnings }) {
  const notes = [...warnings], rows = flatten(root, notes)
  return { title, info: { ...info, Values: rows.length }, columns: ['key', 'type', 'value', ...(rows.some(row => row.cells.time) ? ['time'] : [])], rows, warnings: [...new Set(notes)] }
}
export function plistView(bytes) {
  const plist = readPlist(bytes)
  return view(plist.archiver ? 'Property list with a keyed archive' : 'Property list', { Form: plist.format, ...(plist.archiver ? { Archive: plist.archiver, 'Classes in the archive': plist.classes.join(', ') } : {}) }, plist)
}
export function preferencesView(bytes) {
  const warnings = [], root = parsePreferences(text(bytes), warnings)
  return view('Android preferences', { Form: 'shared_prefs XML' }, { root, warnings })
}

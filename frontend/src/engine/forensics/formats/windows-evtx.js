/**
 * Windows event logs (EVTX, format 3.x): a 4 KiB file header, then 64 KiB chunks. Each chunk is self-contained: its
 * records are binary XML that points to names and templates stored elsewhere in the same chunk, so one chunk can be
 * read when its neighbours are damaged.
 *
 * Layout and token numbers follow the libevtx format documentation and MS-EVEN6; how a value is written as text
 * follows what Windows itself renders. Message strings live in DLLs of the examined system, not in the log. The
 * sentences come from windows-events.js, and unknown events show their fields instead.
 */
import { FormatError, guid, hex, isAscii, latin1, need, slice, text16, u16, u32, u64, i64, isZero } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { LIMITS } from '../limits.js'
import { fromFiletime, fromIso } from '../time.js'
import { fromSystemtime, sid } from './windows-values.js'
import { describeEvent } from './windows-events.js'

const CHUNK = 65536, HEADER = 4096, FIRST = 512, NO_CRC = 4
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** Fixed sizes of value types that can be array items. */
const SIZES = { 3: 1, 4: 1, 5: 2, 6: 2, 7: 4, 8: 4, 9: 8, 10: 8, 11: 4, 12: 8, 13: 4, 15: 16, 17: 8, 18: 16, 20: 4, 21: 8 }

const cut = value => { const end = value.indexOf('\0'); return end < 0 ? value : value.slice(0, end) }
const view = (b, at, size) => new DataView(b.buffer, b.byteOffset + at, size)
const number = value => Object.is(value, -0) ? '-0' : String(value)
/** Seven digits and always a Z, as Windows writes it. */
const ticksText = ticks => fromFiletime(ticks)?.iso ?? (ticks === 0n ? '1601-01-01T00:00:00.0000000Z' : String(ticks))

/** One value as text. A size that does not fit the type is shown as hex rather than guessed. */
function scalar(b, type, at, size) {
  need(b, at, size, 'value')
  if (type === 1) return cut(text16(b.subarray(at, at + (size & ~1))))
  if (type === 2) return cut(latin1(b.subarray(at, at + size)))
  if (type === 14) return hex(b.subarray(at, at + size)).toUpperCase()
  if (type === 19) return sid(b, at, size)?.text ?? hex(b.subarray(at, at + size)).toUpperCase()
  if (type === 13 && size > 0) return isZero(b.subarray(at, at + size)) ? 'false' : 'true'
  if (type === 16 && (size === 4 || size === 8)) return `0x${(size === 8 ? u64(b, at) : u32(b, at)).toString(16)}`
  if (SIZES[type] !== size) return size ? hex(b.subarray(at, at + size)).toUpperCase() : ''
  switch (type) {
    case 3: return String((b[at] << 24) >> 24)
    case 4: return String(b[at])
    case 5: return String((u16(b, at) << 16) >> 16)
    case 6: return String(u16(b, at))
    case 7: return String(u32(b, at) | 0)
    case 8: return String(u32(b, at))
    case 9: return String(i64(b, at))
    case 10: return String(u64(b, at))
    case 11: return number(Number(view(b, at, 4).getFloat32(0, true).toPrecision(7)))
    case 12: return number(view(b, at, 8).getFloat64(0, true))
    case 15: return `{${guid(b, at)}}`
    case 17: return ticksText(u64(b, at))
    // Inside an event a SYSTEMTIME is UTC. One with impossible fields is shown as the bytes it holds.
    case 18: return fromSystemtime(b, at, 'utc', 7)?.iso ?? hex(b.subarray(at, at + 16)).toUpperCase()
    case 20: return `0x${u32(b, at).toString(16)}`
    default: return `0x${u64(b, at).toString(16)}`
  }
}
/** Array values: strings are NUL-separated, everything else has a fixed item size. */
function items(b, type, at, size) {
  const base = type & 0x7f
  if (base === 1) { const parts = text16(slice(b, at, size & ~1)).split('\0'); return parts.at(-1) === '' ? parts.slice(0, -1) : parts }
  if (base === 2) { const parts = latin1(slice(b, at, size)).split('\0'); return parts.at(-1) === '' ? parts.slice(0, -1) : parts }
  const width = SIZES[base] ?? (base === 16 ? 8 : 0)
  if (!width || size % width) return [hex(slice(b, at, size)).toUpperCase()]
  return Array.from({ length: size / width }, (_, i) => scalar(b, base, at + i * width, width))
}

/** Reads binary XML of one chunk. Names and templates are cached by offset because every record refers back to them. */
class ChunkXml {
  constructor(bytes) { this.b = bytes; this.names = new Map(); this.templates = new Map(); this.budget = 0; this.end = 0 }

  spend(count = 1) { if ((this.budget -= count) < 0) throw new FormatError('The binary XML of this record is too large or refers to itself') }

  name(offset) {
    if (!this.names.has(offset)) {
      const length = u16(this.b, offset + 6)
      if (length > 1024) throw new FormatError(`The name at chunk offset ${offset} is damaged`)
      this.names.set(offset, text16(slice(this.b, offset + 8, length * 2, 'name')))
    }
    return this.names.get(offset)
  }
  /** `[name, next position]`: a name is stored in place the first time and only referred to after that. */
  nameAt(at) { const offset = u32(this.b, at); return [this.name(offset), offset === at + 4 ? at + 14 + u16(this.b, offset + 6) * 2 : at + 4] }

  definition(offset, depth) {
    const known = this.templates.get(offset)
    if (known === null) throw new FormatError(`The template at chunk offset ${offset} refers to itself`)
    if (known) return known
    this.templates.set(offset, null)
    const size = u32(this.b, offset + 20)
    try {
      need(this.b, offset + 24, size, 'template')
      const parsed = { id: guid(this.b, offset + 4), size, nodes: this.parse(offset + 24, offset + 24 + size, depth + 1, true).nodes }
      this.templates.set(offset, parsed)
      return parsed
    } catch (error) { this.templates.delete(offset); throw error }
  }

  instance(at, end, depth) {
    const { b } = this, offset = u32(b, at + 6)
    const definition = this.definition(offset, depth)
    let next = at + 10
    if (offset === next) next += 24 + definition.size
    const count = u32(b, next)
    if (count * 4 > end - next) throw new FormatError(`A template instance claims ${count} values`)
    const values = []
    let data = next + 4 + count * 4
    for (let i = 0; i < count; i++) {
      const size = u16(b, next + 4 + i * 4), type = b[next + 6 + i * 4]
      need(b, data, size, 'template value')
      values.push({ type, at: data, size }); data += size
    }
    return { node: { template: definition.nodes, values }, next: data }
  }

  /**
   * Tokens between `at` and `end`. `dependent` says whether elements carry a dependency id. They do inside a template
   * definition; elements written directly into a record or into a value of the binary XML type have none.
   */
  parse(at, end, depth, dependent) {
    const { b } = this, nodes = []
    if (depth > 40) throw new FormatError('The binary XML is nested too deeply')
    while (at < end) {
      this.spend()
      const token = b[at], kind = token & 0xbf
      if (kind === 0x00) { at++; break }
      if (kind === 0x04) return { nodes, at: at + 1 }
      if (kind === 0x0f) { at += 4; continue }
      if (kind === 0x01) {
        const start = at + (dependent ? 3 : 1), size = u32(b, start)
        need(b, start + 4, size, 'element')
        const element = { name: '', attrs: [], kids: [] }
        let next
        ;[element.name, next] = this.nameAt(start + 4)
        if (token & 0x40) {
          const stop = next + 4 + u32(b, next)
          need(b, next, stop - next, 'attribute list')
          next += 4
          while (next < stop) {
            if ((b[next] & 0xbf) !== 0x06) throw new FormatError(`Unexpected token 0x${b[next].toString(16)} in an attribute list`)
            const [name, from] = this.nameAt(next + 1), value = this.parts(from, stop, depth)
            element.attrs.push({ name, parts: value.nodes }); next = value.at
          }
        }
        if (b[next] === 0x02) { const content = this.parse(next + 1, start + 4 + size, depth + 1, dependent); element.kids = content.nodes; next = content.at }
        else if (b[next] === 0x03) next++
        else throw new FormatError(`Element ${element.name} is not closed`)
        nodes.push(element); at = next
      } else if (kind === 0x0c) { const { node, next } = this.instance(at, end, depth); nodes.push(node); at = next }
      else if (kind === 0x0a) { const [name, next] = this.nameAt(at + 1); nodes.push({ pi: name, data: '' }); at = next }
      else if (kind === 0x0b) { const length = u16(b, at + 1) * 2; if (nodes.at(-1)?.pi) nodes.at(-1).data = text16(slice(b, at + 3, length)); at += 3 + length }
      else { const part = this.part(at); if (!part) throw new FormatError(`Unknown binary XML token 0x${token.toString(16)}`); nodes.push(part.node); at = part.at }
    }
    return { nodes, at }
  }
  /** Text-like tokens: they appear in element content and in attribute values. */
  part(at) {
    const { b } = this, kind = b[at] & 0xbf
    if (kind === 0x05) { const length = u16(b, at + 2) * 2; return { node: text16(slice(b, at + 4, length, 'text')), at: at + 4 + length } }
    if (kind === 0x07) { const length = u16(b, at + 1) * 2; return { node: { cdata: text16(slice(b, at + 3, length, 'CDATA')) }, at: at + 3 + length } }
    if (kind === 0x08) return { node: String.fromCharCode(u16(b, at + 1)), at: at + 3 }
    if (kind === 0x09) { const [name, next] = this.nameAt(at + 1); return { node: ENTITIES[name] ?? `&${name};`, at: next } }
    if (kind === 0x0d || kind === 0x0e) return { node: { value: u16(b, at + 1), optional: kind === 0x0e }, at: at + 4 }
    return null
  }
  parts(at, end, depth) {
    const nodes = []
    for (;;) {
      this.spend()
      const part = at < end ? this.part(at) : null
      if (!part) { if (!nodes.length && depth >= 0 && at < end && (this.b[at] & 0xbf) !== 0x06) throw new FormatError('An attribute has no value'); return { nodes, at } }
      nodes.push(part.node); at = part.at
    }
  }

  /** Replaces substitutions by values and returns plain elements `{ name, attrs, kids }` with text in `kids`. */
  resolve(nodes, values, depth) {
    const out = []
    if (depth > 40) throw new FormatError('The binary XML is nested too deeply')
    for (const node of nodes) {
      this.spend()
      if (typeof node === 'string' || node.cdata !== undefined || node.pi) out.push(node)
      else if (node.template) out.push(...this.resolve(node.template, node.values, depth + 1))
      else if (node.name !== undefined) out.push(...this.element(node, values, depth))
      else out.push(...this.value(values[node.value], depth))
    }
    return out
  }
  value(value, depth) {
    if (!value || value.type === 0) return []
    if (value.type === 0x21) return value.size ? this.resolve(this.parse(value.at, value.at + value.size, depth + 1, false).nodes, [], depth + 1) : []
    if (value.type & 0x80) return [items(this.b, value.type, value.at, value.size).join(', ')]
    return [scalar(this.b, value.type, value.at, value.size)]
  }
  element(node, values, depth) {
    const attrs = []
    for (const attr of node.attrs) {
      const only = attr.parts.length === 1 && typeof attr.parts[0] === 'object' ? values[attr.parts[0].value] : null
      if (attr.parts.length && attr.parts.every(part => part.optional && !values[part.value]?.type)) continue
      const text = this.resolve(attr.parts, values, depth + 1).map(part => typeof part === 'string' ? part : part.cdata ?? '').join('')
      attrs.push(only?.type === 17 && only.size === 8 ? { name: attr.name, text, ticks: u64(this.b, only.at) } : { name: attr.name, text })
    }
    const single = node.kids.length === 1 && node.kids[0].value !== undefined ? node.kids[0] : null, value = single && values[single.value]
    // An optional value that is absent removes the element; Windows leaves out <Version> of a classic event this way.
    if (single?.optional && !value?.type) return []
    if (value && value.type & 0x80) {
      const list = items(this.b, value.type, value.at, value.size)
      this.spend(list.length)
      return (list.length ? list : ['']).map(item => ({ name: node.name, attrs, kids: item === '' ? [] : [item] }))
    }
    return [{ name: node.name, attrs, kids: this.resolve(node.kids, values, depth + 1) }]
  }

  /** The elements of one record. `end` is set to the first byte after its binary XML. */
  document(at, end) {
    this.budget = 60000
    const parsed = this.parse(at, end, 0, false)
    this.end = parsed.at
    return this.resolve(parsed.nodes, [], 0)
  }
}

const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Indented XML, close to the XML view of Event Viewer. */
export function toXml(node, indent = '') {
  if (typeof node === 'string') return escape(node)
  if (node.cdata !== undefined) return `<![CDATA[${node.cdata}]]>`
  if (node.pi) return `<?${node.pi} ${node.data}?>`
  const open = `${indent}<${node.name}${node.attrs.map(attr => ` ${attr.name}="${escape(attr.text).replace(/"/g, '&quot;')}"`).join('')}`
  if (!node.kids.length) return `${open} />`
  if (node.kids.some(kid => typeof kid === 'string' || kid.cdata !== undefined)) return `${open}>${node.kids.map(kid => toXml(kid)).join('')}</${node.name}>`
  return `${open}>\n${node.kids.map(kid => toXml(kid, `${indent}  `)).join('\n')}\n${indent}</${node.name}>`
}

const isElement = node => typeof node === 'object' && node.kids !== undefined
const textOf = node => node.kids.map(kid => typeof kid === 'string' ? kid : kid.cdata ?? (kid.kids ? textOf(kid) : '')).join('')
const child = (node, name) => node?.kids.find(kid => kid.name === name) ?? null
const attribute = (node, name) => node?.attrs.find(attr => attr.name === name) ?? null
/** Filters address a field by its name, so a name keeps only the characters a filter can spell. */
const fieldName = name => name.replace(/[^\w@.-]+/g, '_')

/** `[name, text]` pairs of EventData, UserData and any other payload next to System. */
function payload(event) {
  const fields = []
  const walk = (node, path) => {
    for (const attr of node.attrs) if (!/^xmlns(?::|$)/.test(attr.name)) fields.push([[...path, attr.name].join('.'), attr.text])
    const inner = node.kids.filter(isElement)
    if (!inner.length) { if (path.length) fields.push([path.join('.'), textOf(node)]); return }
    for (const kid of inner) walk(kid, [...path, kid.name])
  }
  for (const part of event.kids.filter(node => isElement(node) && node.name !== 'System')) {
    if (part.name === 'EventData') {
      let unnamed = 0
      for (const node of part.kids.filter(isElement)) {
        // Classic events have no field names; the position is the only label they offer.
        if (node.name === 'Data') fields.push([attribute(node, 'Name')?.text || `Data${++unnamed}`, textOf(node)])
        else walk(node, [node.name])
      }
    } else if (part.name === 'UserData') {
      // The wrapper element under UserData names the event type; its children are the fields.
      for (const node of part.kids.filter(isElement)) walk(node, [])
    } else walk(part, [part.name])
  }
  return fields
}

const LEVELS = { 0: 'Information', 1: 'Critical', 2: 'Error', 3: 'Warning', 4: 'Information', 5: 'Verbose' }
const COLUMNS = ['TimeCreated', 'EventID', 'Provider', 'Level', 'Computer', 'Channel']
/** Payload columns that answer "who, from where, what" come first; the rest keep the order of the log. */
const FIRST_COLUMNS = ['TargetUserName', 'IpAddress', 'LogonType', 'NewProcessName', 'Image', 'CommandLine', 'ServiceName', 'ImagePath', 'param1', 'param2', 'TaskName', 'ActionName', 'QueryName', 'DestinationIp', 'DestinationPort', 'TargetFilename', 'TargetObject', 'Details', 'ScriptBlockText', 'User', 'Address', 'SessionID', 'InstanceId', 'instance', 'Model', 'SerialNumber', 'SubjectUserName']

/** Cells and stamp of one decoded event. */
function eventCells(root, written) {
  const system = child(root, 'System'), provider = child(system, 'Provider'), execution = child(system, 'Execution')
  const value = name => { const node = child(system, name); return node ? textOf(node) : '' }
  const time = attribute(child(system, 'TimeCreated'), 'SystemTime')
  const stamp = time?.ticks !== undefined ? fromFiletime(time.ticks) : time ? fromIso(time.text) : written
  const keywords = value('Keywords'), bits = /^0x[0-9a-f]{1,16}$/i.test(keywords) ? BigInt(keywords) : 0n, qualifiers = attribute(child(system, 'EventID'), 'Qualifiers')
  const cells = {
    TimeCreated: stamp?.iso ?? '', EventID: value('EventID'), Provider: (attribute(provider, 'Name') ?? attribute(provider, 'EventSourceName'))?.text ?? '',
    Level: LEVELS[value('Level')] ?? value('Level'), Computer: value('Computer'), Channel: value('Channel'),
  }
  const system2 = {
    EventRecordID: value('EventRecordID'), Version: value('Version'), Qualifiers: qualifiers?.text ?? '', Task: value('Task'), Opcode: value('Opcode'),
    Keywords: bits & 0x20000000000000n ? 'Audit Success' : bits & 0x10000000000000n ? 'Audit Failure' : keywords,
    'Execution.ProcessID': attribute(execution, 'ProcessID')?.text ?? '', 'Execution.ThreadID': attribute(execution, 'ThreadID')?.text ?? '',
    'Security.UserID': attribute(child(system, 'Security'), 'UserID')?.text ?? '', ActivityID: attribute(child(system, 'Correlation'), 'ActivityID')?.text ?? '',
  }
  const fields = {}, names = []
  for (const [raw, text] of payload(root)) {
    let name = fieldName(raw)
    // Event 104 has a payload field called Channel too. The filter still finds `EventData.Channel` by its last part.
    if (Object.hasOwn(cells, name) || Object.hasOwn(system2, name)) name = `EventData.${name}`
    if (Object.hasOwn(fields, name)) fields[name] += `, ${text}`
    else { fields[name] = text; names.push(name) }
  }
  return { stamp, cells: { ...cells, ...fields, ...Object.fromEntries(Object.entries(system2).filter(([, text]) => text !== '')) }, fields, names }
}

const u64Number = (b, at) => Number(u64(b, at))
const recordAt = (b, at) => at + 28 <= b.length && b[at] === 0x2a && b[at + 1] === 0x2a && b[at + 2] === 0 && b[at + 3] === 0
/** A record is complete when its size fits the chunk and the copy of the size at its end agrees. `end` allows a record to end there without the copy. */
function recordSize(b, at, end = 0) {
  if (!recordAt(b, at)) return 0
  const size = u32(b, at + 4)
  return size >= 28 && at + size <= b.length && (u32(b, at + size - 4) === size || at + size === end) ? size : 0
}
/** The first complete record between two positions that `accept` agrees to, or null. */
function seek(b, from, to, { end = 0, accept = () => true } = {}) {
  for (let at = from; at + 28 <= to; at++) {
    const size = b[at] === 0x2a ? recordSize(b, at, end) : 0
    if (size && at + size <= to && accept(at)) return { at, size }
  }
  return null
}
/** All complete records in space that no live record accounts for. */
function carve(b, from, to, end = 0) {
  const found = []
  for (let record = seek(b, from, to, { end }); record; record = seek(b, record.at + record.size, to, { end })) found.push(record)
  return found
}

/** Size of a record whose end is missing or changed. Its number must be the expected one, so that no other data is taken for a record. */
function brokenSize(b, at, expected) {
  const size = recordAt(b, at) && u64Number(b, at + 8) === expected ? u32(b, at + 4) : 0
  return size >= 28 && at + size <= b.length ? size : 0
}
/**
 * Records of a chunk. The chunk header says where its records end and which number the last one has. Behind a damaged record
 * the list goes on with the next complete record in that range whose number can follow. `lost` are other records in damaged
 * parts, and `rest` are records in the unused space at the end.
 */
function chunkRecords(b, warnings, label) {
  const live = [], lost = [], bad = [], free = Math.min(CHUNK, Math.max(FIRST, u32(b, 48))), last = u64Number(b, 32)
  let at = FIRST, next = u64Number(b, 24)
  while (at < free) {
    const size = recordSize(b, at)
    if (size) { live.push({ at, size }); next = u64Number(b, at + 8) + 1; at += size; continue }
    if (isZero(b.subarray(at, free))) break
    bad.push(at)
    const broken = brokenSize(b, at, next)
    if (broken) { live.push({ at, size: broken, broken: true }); at += 28; next++ }
    const following = seek(b, at, free, { accept: place => { const number = u64Number(b, place + 8); return number >= next && number <= last } })
    lost.push(...carve(b, at, following?.at ?? free))
    at = following?.at ?? free
  }
  if (bad.length) warnings.push(`${label}: the record at chunk offset ${bad[0]} is damaged${bad.length > 1 ? `, and so are ${bad.length - 1} later ones` : ''}. The reader went on with the next complete record of the chunk.`)
  return { live, lost, rest: carve(b, Math.max(at, free), CHUNK) }
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
/** Ranges of missing record ids, longest first in the text only when there are many. */
function gapsOf(ids) {
  const gaps = []
  for (let i = 1; i < ids.length; i++) if (ids[i] > ids[i - 1] + 1) gaps.push({ after: ids[i - 1], before: ids[i], missing: ids[i] - ids[i - 1] - 1 })
  return gaps
}

export function readEvtx(bytes) {
  if (!isAscii(bytes, 0, 'ElfFile\0')) throw new FormatError('This is not a Windows event log: the ElfFile signature is missing')
  need(bytes, 0, 128, 'event log header')
  const warnings = [], rows = [], columns = new Map(), used = new Set(), liveKeys = new Set(), numbers = []
  const flags = u32(bytes, 120), stated = u16(bytes, 42), nextId = u64Number(bytes, 24), major = u16(bytes, 38), minor = u16(bytes, 36), offset = u16(bytes, 40) || HEADER
  if (!(flags & NO_CRC) && crc32(bytes.subarray(0, 120)) !== u32(bytes, 124)) warnings.push('The checksum of the file header does not match: the header was changed or damaged.')
  if (flags & 1) warnings.push('The log is marked as not closed cleanly (dirty flag). Counts in its header can be out of date; this is normal for a log copied from a running system.')
  if ((bytes.length - offset) % CHUNK) warnings.push(`The file ends inside a chunk: ${(bytes.length - offset) % CHUNK} bytes after the last complete chunk were not read.`)

  let chunks = 0, damaged = 0, stale = 0, capped = false
  const pending = [], renumbered = []
  const add = (row, id, at) => { const unique = used.has(id) ? `${id}@0x${at.toString(16)}` : id; used.add(unique); rows.push({ id: unique, ...row }) }
  const decode = (xml, record, base) => {
    const { b } = xml, { at, size, broken } = record, headerId = u64Number(b, at + 8), written = fromFiletime(u64(b, at + 16)), place = base + at
    try {
      if (broken) throw new FormatError('its end is missing or was changed. In a copy of a log that was in use, the last record can be only half written')
      const root = xml.document(at + 24, at + size - 4).find(isElement)
      if (!root) throw new FormatError('the record holds no event')
      const { stamp, cells, fields, names } = eventCells(root, written), id = Number(cells.EventRecordID || headerId)
      return { id, headerId, end: xml.end, names, row: { cells, stamp, ...describeEvent(cells, fields), raw: toXml(root) }, place }
    } catch (error) {
      if (!(error instanceof FormatError)) throw error
      return { id: headerId, headerId, end: at + size, names: [], problem: error.message, row: { cells: { TimeCreated: written?.iso ?? '', EventRecordID: String(headerId) }, stamp: written, kind: 'Damaged record', text: `Record ${headerId} could not be decoded: ${error.message}`, raw: hex(b.subarray(at, Math.min(at + size, at + 256)), ' ') }, place }
    }
  }
  for (let base = offset, index = 0; base + CHUNK <= bytes.length; base += CHUNK, index++) {
    const b = bytes.subarray(base, base + CHUNK), label = `Chunk ${index}`
    if (!isAscii(b, 0, 'ElfChnk\0')) {
      const found = carve(b, 0, CHUNK)
      if (found.length) { warnings.push(`${label} has no valid header; ${plural(found.length, 'record')} in it ${found.length === 1 ? 'was' : 'were'} found by signature.`); pending.push({ xml: new ChunkXml(b), base, found, where: 'a chunk without a valid header' }) }
      else if (index < stated) warnings.push(`${label} has no valid header and holds no records.`)
      continue
    }
    chunks++
    const checked = !((u32(b, 120) | flags) & NO_CRC), free = Math.min(CHUNK, Math.max(FIRST, u32(b, 48)))
    if (checked && crc32(b.subarray(128, FIRST), crc32(b.subarray(0, 120))) !== u32(b, 124)) warnings.push(`${label}: the checksum of the chunk header does not match.`)
    if (checked && crc32(b.subarray(FIRST, free)) !== u32(b, 52)) warnings.push(`${label}: the checksum of the event records does not match. Records were changed after the log service wrote them, or the log was still open.`)
    if (!checked) warnings.push(`${label} was written without checksums, so changes to its records cannot be detected this way.`)
    const xml = new ChunkXml(b), { live, lost, rest } = chunkRecords(b, warnings, label)
    for (const record of live) {
      if (rows.length >= LIMITS.records) { capped = true; break }
      const event = decode(xml, record, base)
      if (event.problem) damaged++
      if (event.id !== event.headerId) renumbered.push(event.id)
      liveKeys.add(`${event.id}/${event.row.stamp?.raw}`); numbers.push(event.id)
      for (const field of event.names) columns.set(field, (columns.get(field) ?? 0) + 1)
      add(event.row, `record/${event.id}`, event.place)
      // A record that is much longer than its content can hide the next one: its size was stretched to skip it. The copy of
      // the stretched size then lies on the last four bytes of the hidden record.
      const stop = record.at + record.size, hidden = event.problem ? [] : carve(b, event.end, stop, stop)
      if (hidden.length) pending.push({ xml, base, found: hidden, where: `unused space inside record ${event.id}` })
    }
    if (lost.length) pending.push({ xml, base, found: lost, where: 'a damaged part of a chunk' })
    if (rest.length) pending.push({ xml, base, found: rest, where: 'unused chunk space' })
    if (capped) break
  }

  // Slack comes last: only now is it known which ids are still present as live records.
  let recovered = 0
  for (const { xml, base, found, where } of pending) for (const record of found) {
    if (rows.length >= LIMITS.records) { capped = true; break }
    const event = decode(xml, record, base)
    if (liveKeys.has(`${event.id}/${event.row.stamp?.raw}`)) { stale++; continue }
    recovered++
    for (const field of event.names) columns.set(field, (columns.get(field) ?? 0) + 1)
    add({ ...event.row, recovered: true, cells: { ...event.row.cells, Recovered: where }, kind: `${event.row.kind} (recovered)`, text: `${event.row.text} [recovered from ${where}]` }, `slack/${event.id}`, event.place)
  }
  if (capped) warnings.push(`Only the first ${LIMITS.records} records are shown.`)
  if (damaged) warnings.push(`${plural(damaged, 'record')} could not be decoded; the table shows ${damaged === 1 ? 'it' : 'them'} as damaged.`)
  if (recovered) warnings.push(`${plural(recovered, 'record')} ${recovered === 1 ? 'was' : 'were'} found outside the list of live records and ${recovered === 1 ? 'is' : 'are'} marked "recovered". Such a record was removed from the list or never counted; Event Viewer does not show it. The names and templates it needs may have been overwritten since, so confirm its content in the raw bytes.`)

  numbers.sort((a, b) => a - b)
  // An export and a log of forwarded events count their own records in the headers. The events keep the numbers of the first log.
  const exported = renumbered.length * 2 > numbers.length, gaps = gapsOf(numbers), missing = gaps.reduce((sum, gap) => sum + gap.missing, 0)
  if (renumbered.length && !exported) warnings.push(`${plural(renumbered.length, 'record')} ${renumbered.length === 1 ? 'has' : 'have'} another number in the header than in the event (${renumbered.slice(0, 5).join(', ')}${renumbered.length > 5 ? ', and more' : ''}). Either the file joins several logs, or it mixes older and newer parts of one log, as a copy of a log in use can, or records were edited.`)
  if (gaps.length) {
    const listed = gaps.slice(0, 5).map(gap => gap.missing === 1 ? `${gap.after + 1}` : `${gap.after + 1} to ${gap.before - 1}`).join(', ')
    warnings.push(`Record ids are not continuous: ${plural(missing, 'id')} ${missing === 1 ? 'is' : 'are'} missing (${listed}${gaps.length > 5 ? `, and ${gaps.length - 5} more gaps` : ''}). ${exported ? 'The headers have their own numbers, so this file is an export or a collection of forwarded events, and a filter leaves such gaps.' : 'Windows numbers records without gaps, so records were removed or damaged, or this is a filtered copy.'}`)
  }
  if (!exported && !(flags & 1) && numbers.length && nextId && nextId !== numbers.at(-1) + 1) warnings.push(`The file header expects record ${nextId} next, but the last record present is ${numbers.at(-1)}.`)

  const present = [...columns.keys()], ordered = [...FIRST_COLUMNS.filter(field => columns.has(field)), ...present.filter(field => !FIRST_COLUMNS.includes(field))]
  const distinct = key => { const found = [...new Set(rows.map(row => row.cells[key]).filter(Boolean))]; return `${found.slice(0, 8).join(', ')}${found.length > 8 ? ` and ${found.length - 8} more` : ''}` }
  return {
    title: 'Windows event log',
    info: {
      Format: `EVTX ${major}.${minor}`, Channel: distinct('Channel'), Computer: distinct('Computer'), Chunks: chunks, Records: numbers.length, 'First record id': numbers[0] ?? '', 'Last record id': numbers.at(-1) ?? '', 'Missing record ids': missing,
      'Damaged records': damaged, 'Recovered records': recovered, 'Old copies left out': stale, 'Closed cleanly': flags & 1 ? 'no' : 'yes', 'Exported or forwarded': exported ? 'yes' : 'no',
    },
    columns: [...COLUMNS, ...ordered, ...(recovered ? ['Recovered'] : [])], rows, warnings,
  }
}

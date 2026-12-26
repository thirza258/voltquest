/**
 * Program files: PE (Windows) and ELF (Linux, firmware). Static analysis only: the readers take the file apart, the code view
 * decodes instructions, and the trace computes in JavaScript. No operation starts a program.
 *
 * There is no opener on purpose. A program with an opener would show its parts as files, and the times in its header would
 * then be missing in the timeline.
 */
import { FormatError, hex, isAscii, latin1, text, unhex } from '../bytes.js'
import { decodeBytes } from '../decode.js'
import { digests, entropy } from '../hash.js'
import { LIMITS } from '../limits.js'
import { parseRef } from '../refs.js'
import { resolve, walk } from '../vfs.js'
import { compareReport, readReport, summarizeReport } from './binaries-behaviour.js'
import { disassemble, functionsOf, graph, hexAddress } from './binaries-code.js'
import { parseElf } from './binaries-elf.js'
import { ARGUMENTS, trace } from './binaries-emulate.js'
import { observe } from './binaries-observe.js'
import { hexNumber, parsePe } from './binaries-pe.js'
import { YARA_LIMITS, parseRules, scanBytes } from './binaries-yara.js'

export const isPe = bytes => isAscii(bytes, 0, 'MZ')
export const isElf = bytes => isAscii(bytes, 0, '\x7fELF')
export function parseProgram(bytes) {
  if (isPe(bytes)) return parsePe(bytes)
  if (isElf(bytes)) return parseElf(bytes)
  throw new FormatError('This is not a PE or ELF program file')
}

/* -- records -- */
/** `#` and `:/` separate the parts of a reference, so names from the file must not contain them. */
const safe = value => String(value).replace(/[#%\s\p{Cc}]|:(?=\/)/gu, char => `%${char.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}`)
const place = value => value === null || value === undefined ? '' : hexNumber(value)
const functionName = item => item.name ?? `ord${item.ordinal}`
const quoted = value => String(value).length > 200 ? `${String(value).slice(0, 200)}…` : String(value)

/**
 * Everything in a program that can be a finding: `{ id, group, name, detail, rva, offset, size, entropy, sha256, stamp, kind, text, item }`.
 * `offset` and `size` describe bytes of the file, so a part can also be extracted by its id. `item` is the parsed part itself.
 */
export function partsOf(file) {
  const rows = [], used = new Set(), next = new Map()
  const add = (id, group, name, row = {}) => {
    let unique = id
    // Section names and imports may repeat. The second one becomes "name~2".
    for (let n = next.get(id) ?? 2; used.has(unique); n++) { unique = `${id}~${n}`; next.set(id, n + 1) }
    used.add(unique)
    rows.push({ id: unique, group, name: quoted(name), detail: '', rva: null, offset: null, size: null, entropy: null, sha256: null, stamp: null, kind: group, item: null, ...row })
  }
  // The clock of the build computer wrote these times, not the clock of the device that the evidence comes from.
  const time = (id, name, stamp, offset, caveat) => { if (stamp) add(`time/${id}`, 'time', name, { detail: caveat, offset, size: 4, stamp: { ...stamp, otherClock: true }, kind: name, text: `${name}: ${stamp.iso} (${caveat})` }) }
  const measured = item => ({ offset: item.offset, size: item.size, entropy: item.entropy, sha256: item.sha256, item })

  if (file.format === 'pe') {
    // A build that is marked as reproducible stores a hash where the time belongs. It must not appear in a timeline.
    const at = file.fields.find(item => item.name === 'TimeDateStamp').offset, caveat = 'written by the linker, can be set to any value'
    if (file.reproducible) add('time/coff', 'time', 'Header time', { detail: `${hexNumber(file.header.TimeDateStamp)} is a hash of a reproducible build, not a time`, offset: at, size: 4 })
    else {
      time('coff', 'Program linked', file.stamp, at, caveat)
      // Linkers copy the header time to the other tables. Only a different time is an event of its own.
      const inner = (id, name, stamp, offset) => { if (stamp?.ms !== file.stamp?.ms) time(id, name, stamp, offset, caveat); else if (stamp) add(`time/${id}`, 'time', name, { detail: 'same as the header time', offset, size: 4 }) }
      inner('export', 'Export table written', file.exports?.time, file.exports?.offset + 4)
      inner('resource', 'Resources written', file.resourceTime, null)
      for (const item of file.debug) inner('debug', `Debug entry written (${item.type})`, item.time, null)
    }
    for (const item of file.bound) time(`bound/${safe(item.dll)}`, `Bound to ${item.dll}`, item.time, null, 'header time of the library that was used for binding')
  }
  for (const item of file.fields) add(`header/${safe(item.name)}`, 'header', item.name, { detail: `${item.value} (${hexNumber(item.value)})`, offset: item.offset, size: item.size, item })
  for (const item of file.sections) add(`section/${safe(item.name) || item.index}`, 'section', item.name, { detail: [item.flags, ...item.kinds ?? [item.type]].join(' '), rva: item.rva, ...measured(item) })
  for (const item of file.segments ?? []) add(`segment/${item.index}`, 'segment', item.type, { detail: `${item.flags} ${hexAddress(item.address)}`, offset: item.offset, size: item.fileSize, item })
  for (const item of file.libraries) add(`library/${safe(item.name)}`, 'library', item.name, { detail: item.delay ? 'delay-loaded' : item.bound ? 'bound' : '', offset: item.offset, item })
  for (const item of file.imports) add(`${item.delay ? 'delay-import' : 'import'}/${item.dll ? `${safe(item.dll)}!` : ''}${safe(functionName(item))}`, 'import', functionName(item), { detail: `${item.dll ?? ''}${item.known ? ` (${item.known})` : ''}${item.delay ? ' delay-loaded' : ''}`.trim(), rva: item.thunk ?? null, offset: item.offset, item })
  for (const item of file.exports?.functions ?? file.exports ?? []) add(`export/${safe(functionName(item))}`, 'export', functionName(item), { detail: item.forwarder ? `forwards to ${item.forwarder}` : item.ordinal === undefined ? item.type : `ordinal ${item.ordinal}`, rva: item.rva, offset: item.offset, item })
  for (const item of file.resources ?? []) add(`resource/${safe(item.type)}/${safe(item.name)}/${item.language}`, 'resource', `${item.type} ${item.name}`, { detail: `language ${item.language}${item.locale ? ` (${item.locale})` : ''}`, rva: item.rva, ...measured(item) })
  for (const item of file.version?.strings ?? []) add(`version/${safe(item.name)}`, 'version', item.name, { detail: quoted(item.value), offset: item.offset, item })
  if (file.pdb) add('debug/pdb', 'debug', 'Symbol file path', { detail: quoted(file.pdb.path), offset: file.pdb.offset, size: file.pdb.size, item: file.pdb })
  if (file.rich) add('rich/0', 'header', 'Rich header', { detail: `${file.rich.entries.length} tool entries, checksum ${file.rich.valid ? 'correct' : 'wrong'}`, offset: file.rich.offset, item: file.rich })
  if (file.buildId) add('note/build-id', 'note', 'GNU build ID', { detail: file.buildId })
  if (file.goBuildId) add('note/go-build-id', 'note', 'Go build ID', { detail: quoted(file.goBuildId) })
  for (const [index, item] of (file.comment ?? []).entries()) add(`comment/${index}`, 'note', 'Compiler comment', { detail: quoted(item) })
  for (const [index, item] of (file.certificates ?? []).entries()) add(`certificate/${index}`, 'certificate', item.type, { detail: 'not verified', offset: item.offset, size: item.size, item })
  for (const [index, item] of file.overlay.entries()) add(`overlay/${index}`, 'overlay', 'Data after the last section', measured(item))
  for (const item of file.symbols) if (item.type === 'OBJECT' && item.defined && item.name) add(`symbol/${safe(item.name)}`, 'symbol', item.name, { detail: `data, ${item.size} bytes`, rva: item.rva, offset: file.image.offsetOf(item.rva ?? -1), size: item.size })
  for (const item of functionsOf(file).functions) add(`function/${hexNumber(item.rva)}`, 'function', item.name, { detail: item.sources.join(', '), rva: item.rva, offset: item.offset, size: item.size })
  return rows
}

// The records view translates the title. features/forensics/strings.test.js finds such texts by the form `title: '...'`.
const TITLES = { pe: { title: 'PE program' }, elf: { title: 'ELF program' } }
function programReader(bytes) {
  const file = parseProgram(bytes), parts = partsOf(file), warnings = [...file.warnings]
  if (parts.length > LIMITS.records) warnings.push(`Only the first ${LIMITS.records} of ${parts.length} records are listed`)
  return {
    ...TITLES[file.format], warnings, columns: ['group', 'name', 'detail', 'rva', 'offset', 'size', 'entropy', 'sha256'],
    info: { format: `${file.format.toUpperCase()} ${file.bits}-bit`, machine: file.machine, 'entry point': file.image.entry === null ? 'none' : hexAddress(file.image.base + BigInt(file.image.entry)), sections: file.sections.length, ...(file.imphash ? { imphash: file.imphash } : {}), ...(file.buildId ? { 'build ID': file.buildId } : {}) },
    rows: parts.slice(0, LIMITS.records).map(item => ({ id: item.id, stamp: item.stamp, kind: item.kind, text: item.text ?? `${item.group} ${item.name}${item.detail ? `: ${item.detail}` : ''}`, cells: { group: item.group, name: item.name, detail: item.detail, rva: place(item.rva), offset: place(item.offset), size: item.size ?? '', entropy: item.entropy === null ? '' : item.entropy.toFixed(3), sha256: item.sha256 ?? '' } })),
  }
}

/* -- operations -- */
/** A copy without byte arrays and functions. 64-bit numbers become hexadecimal text, because results leave the worker. Parts that are records get their id as `record`. */
const plain = (value, records = null) => {
  if (typeof value === 'bigint') return hexNumber(value)
  if (Array.isArray(value)) return value.slice(0, LIMITS.rows).map(item => plain(item, records))
  if (!value || typeof value !== 'object') return value
  const id = records?.get(value), entries = Object.entries(value).filter(([, item]) => typeof item !== 'function' && !(item instanceof Uint8Array)).map(([key, item]) => [key, plain(item, records)])
  return Object.fromEntries(id ? [...entries, ['record', id]] : entries)
}

function open(state, ref, format = null) {
  const target = resolve(state.vfs, ref), bytes = target.bytes(), file = parseProgram(bytes)
  if (format && file.format !== format) throw new FormatError(`${target.name} is not ${format === 'pe' ? 'a PE' : 'an ELF'} file`)
  return { target, bytes, file }
}
/** When the evidence was acquired. A derived artifact leads back to the item that it came from. */
function acquiredAt(state, ref) {
  let id = parseRef(ref)?.evidence
  for (let i = 0; i < 20 && id && state.store.isDerived(id); i++) id = parseRef(state.store.derived().find(item => item.id === id)?.parent)?.evidence
  const time = Date.parse(id && !state.store.isDerived(id) ? state.store.item(id).acquisition?.acquiredAt ?? '' : '')
  return Number.isNaN(time) ? null : time
}
const describeFile = ({ target, bytes, file }) => ({ ref: target.ref, name: target.name, format: file.format, size: bytes.length, ...digests(bytes), entropy: entropy(bytes) })

function summary(state, { ref }, format) {
  const opened = open(state, ref, format), { file, target } = opened, { image, unwind, symbols, ...rest } = file, entry = image.entry
  const records = new Map(partsOf(file).filter(row => row.item).map(row => [row.item, row.id]))
  return {
    ...describeFile(opened), ...plain(rest, records), unwindEntries: unwind?.length ?? 0, symbolCount: symbols.length, imageBase: hexNumber(image.base),
    entry: entry === null ? null : { rva: entry, address: hexAddress(image.base + BigInt(entry)), offset: image.offsetOf(entry), section: image.sectionAt(entry)?.name ?? null },
    observations: observe(file, { name: target.name, acquired: acquiredAt(state, target.ref), records }),
  }
}

/** Pairs two lists by key. The result keeps the order of the first list, then adds what only the second one has. */
function pair(a, b, key) {
  const group = list => { const map = new Map(); for (const item of list) { let id = key(item), n = 2; while (map.has(id)) id = `${key(item)}~${n++}`; map.set(id, item) } return map }
  const left = group(a), right = group(b)
  return [...new Set([...left.keys(), ...right.keys()])].map(id => ({ key: id, a: left.get(id) ?? null, b: right.get(id) ?? null }))
}
const onlyIn = (a, b) => { const other = new Set(b); return [...new Set(a)].filter(item => !other.has(item)).slice(0, LIMITS.rows) }

/** Differences between two programs of the same format, for example a known-good file and one that was found. */
function compare(state, { refs }, format) {
  if (refs?.length !== 2) throw new FormatError('Choose two files to compare')
  const [a, b] = refs.map(ref => open(state, ref, format)), A = a.file, B = b.file
  const names = file => file.imports.map(item => `${item.dll ? `${item.dll}!` : ''}${functionName(item)}`), exportNames = file => (file.exports?.functions ?? file.exports ?? []).map(functionName)
  const small = item => item && { rva: item.rva, offset: item.offset, size: item.size, virtualSize: plain(item.virtualSize), flags: item.flags, entropy: item.entropy, sha256: item.sha256 }
  const fields = pair(A.fields, B.fields, item => `${item.group}/${item.name}`).map(item => ({ group: (item.a ?? item.b).group, name: (item.a ?? item.b).name, a: plain(item.a?.value ?? null), b: plain(item.b?.value ?? null) }))
  const hashes = file => new Map(file.sections.filter(item => item.size).map(item => [item.sha256, item.name])), inA = hashes(A), inB = hashes(B)
  let different = a.bytes.length === b.bytes.length ? 0 : null, first = null
  for (let i = 0; i < Math.min(a.bytes.length, b.bytes.length); i++) if (a.bytes[i] !== b.bytes[i]) { first ??= i; if (different === null) break; different++ }
  const value = (name, x, y) => ({ name, a: x ?? null, b: y ?? null, same: (x ?? null) === (y ?? null) })
  return {
    format: A.format, a: describeFile(a), b: describeFile(b), identical: first === null && different === 0, firstDifference: first ?? (different === null ? Math.min(a.bytes.length, b.bytes.length) : null), differentBytes: different,
    fields: fields.filter(item => item.a !== item.b), sameFields: fields.filter(item => item.a === item.b).length,
    sections: pair(A.sections, B.sections, item => item.name).map(({ key, a: x, b: y }) => ({
      name: key, a: small(x), b: small(y), state: !y ? 'only-a' : !x ? 'only-b' : x.sha256 === y.sha256 && x.size === y.size ? 'same' : 'changed',
      // The same content under another name is worth knowing: it shows a renamed section.
      twin: !y && x.size ? inB.get(x.sha256) ?? null : !x && y.size ? inA.get(y.sha256) ?? null : null,
    })),
    imports: { onlyA: onlyIn(names(A), names(B)), onlyB: onlyIn(names(B), names(A)), both: new Set(names(A).filter(item => new Set(names(B)).has(item))).size },
    exports: { onlyA: onlyIn(exportNames(A), exportNames(B)), onlyB: onlyIn(exportNames(B), exportNames(A)) },
    libraries: { onlyA: onlyIn(A.libraries.map(item => item.name), B.libraries.map(item => item.name)), onlyB: onlyIn(B.libraries.map(item => item.name), A.libraries.map(item => item.name)) },
    version: pair(A.version?.strings ?? [], B.version?.strings ?? [], item => item.name).map(item => value(item.key, item.a?.value, item.b?.value)),
    resources: pair(A.resources ?? [], B.resources ?? [], item => `${item.type}/${item.name}/${item.language}`).map(item => ({ ...value(item.key, item.a?.sha256, item.b?.sha256), sizeA: item.a?.size ?? null, sizeB: item.b?.size ?? null })),
    values: [
      ...A.format === 'pe' ? [value('Header time', A.stamp?.iso, B.stamp?.iso), value('Import hash', A.imphash, B.imphash), value('Rich header hash', A.rich?.hash, B.rich?.hash), value('Symbol file path', A.pdb?.path, B.pdb?.path), value('Certificate table', A.certificates.length ? 'present' : 'absent', B.certificates.length ? 'present' : 'absent')] : [value('Build ID', A.buildId, B.buildId), value('Compiler comment', A.comment.join('; ') || null, B.comment.join('; ') || null), value('Symbol table', A.stripped ? 'removed' : 'present', B.stripped ? 'removed' : 'present')],
      value('Data after the last section (bytes)', A.overlay.reduce((sum, item) => sum + item.size, 0), B.overlay.reduce((sum, item) => sum + item.size, 0)),
    ],
    warnings: [...A.warnings.map(item => `A: ${item}`), ...B.warnings.map(item => `B: ${item}`)],
  }
}

/** Takes one section, resource, overlay or certificate out of the file as a derived artifact. */
function extract(state, { ref, part }) {
  const { target, bytes, file } = open(state, ref), row = partsOf(file).find(item => item.id === part)
  if (!row || !/^(section|segment|resource|overlay|certificate)\//.test(part)) throw new FormatError(`${part} is not a part that can be extracted`)
  if (row.offset === null || !row.size) throw new FormatError(`${part} has no bytes in the file`)
  return state.store.addDerived({ parent: `${target.ref}#${part}`, name: `${target.name}-${part.replace(/[^\w.~-]+/g, '-')}.bin`, method: 'Program part', data: bytes.slice(row.offset, row.offset + row.size) })
}

/** Repeats the key over the data. Applying it twice gives the original again. */
export function xorBytes(data, key) {
  if (!key.length) throw new FormatError('The XOR key is empty')
  return Uint8Array.from(data, (byte, i) => byte ^ key[i % key.length])
}
/** A preview of transformations on a byte range, for configuration blocks. `{ id: 'xor', key: '4b1e' }` or a decoder name such as "base64". */
function decodeRange(state, { ref, offset = null, rva = null, length = 256, steps = [] }) {
  const { bytes, file } = open(state, ref), from = offset ?? (rva === null ? null : file.image.offsetOf(rva)), size = Math.min(Math.max(0, Number(length) || 0), LIMITS.sliceBytes)
  if (!Number.isInteger(from) || from < 0 || from >= bytes.length) throw new FormatError('This place is not in the file')
  let data = bytes.slice(from, from + size)
  for (const step of steps) data = step?.id === 'xor' ? xorBytes(data, unhex(String(step.key ?? '').replace(/0x|[\s,]/gi, ''))) : decodeBytes(data, [step?.id ?? step])
  const readable = data.filter(byte => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127)).length
  return { offset: from, length: Math.min(size, bytes.length - from), size: data.length, readable: data.length ? readable / data.length : 0, text: readable === data.length ? latin1(data) : text(data), hex: hex(data.subarray(0, 1024)) }
}

/** Scans files with YARA rules. `inside` also opens archives, disk images and other containers below a reference. */
function yaraScan(state, { rules: source, refs, inside = false }) {
  const rules = parseRules(source), files = [], warnings = [], seen = new Set()
  let scanned = 0, left = LIMITS.inflatedBytes, total = YARA_LIMITS.work * 4, skipped = 0
  const scan = (target, always) => {
    if (seen.has(target.ref)) return
    seen.add(target.ref)
    if (scanned >= 2000 || left < 0 || total < 0) { skipped++; return }
    let row = { ref: target.ref, name: target.name, size: null, results: [], problem: null }
    try {
      const bytes = target.bytes(), budget = { work: Math.min(YARA_LIMITS.work, total) }, before = budget.work
      left -= bytes.length; row.size = bytes.length
      try { row.results = scanBytes(rules, bytes, budget) } finally { total -= before - budget.work }
    } catch (error) { if (!(error instanceof FormatError)) throw error; row.problem = error.message }
    scanned++
    if (always || row.problem || row.results.some(item => item.matched)) files.push(row)
  }
  for (const ref of refs ?? []) {
    const target = resolve(state.vfs, ref)
    if (!target.dir) scan(target, true)
    if (inside) walk(state.vfs, ref, item => scan(item, false))
  }
  if (skipped) warnings.push(`${skipped} files were not scanned, because the scan reached its limit`)
  return { rules: rules.filter(rule => !rule.private).map(rule => rule.name), files, scanned, matched: files.reduce((sum, item) => sum + item.results.filter(result => result.matched).length, 0), warnings }
}

const code = run => (state, { ref, ...where }) => ({ ref: resolve(state.vfs, ref).ref, ...run(open(state, ref).file, where) })

/** A sandbox report next to a program: is the report about this file, and which imported functions were called in the run? */
function compareBehaviour(state, { refs }) {
  if (refs?.length !== 2) throw new FormatError('Choose a report and a program')
  const report = resolve(state.vfs, refs[0]), { target, bytes, file } = open(state, refs[1])
  return { report: { ref: report.ref, name: report.name }, program: { ref: target.ref, name: target.name }, ...compareReport(report.bytes(), file, digests(bytes)) }
}

export default {
  openers: {},
  readers: { pe: programReader, elf: programReader, 'sandbox-report': readReport },
  views: { pe: ['program'], elf: ['program'], 'sandbox-report': ['program'] },
  ops: {
    'pe.summary': (state, args) => summary(state, args, 'pe'),
    'elf.summary': (state, args) => summary(state, args, 'elf'),
    'pe.compare': (state, args) => compare(state, args, 'pe'),
    'elf.compare': (state, args) => compare(state, args, 'elf'),
    'program.extract': extract,
    'code.functions': code(file => ({ format: file.format, machine: file.machine, base: hexNumber(file.image.base), registers: ARGUMENTS[file.format === 'pe' ? 'windows' : 'sysv'], ...functionsOf(file) })),
    'code.disassemble': code(disassemble),
    'code.graph': code(graph),
    'code.trace': code(trace),
    'code.decode': decodeRange,
    'yara.scan': yaraScan,
    'behaviour.summary': (state, { ref }) => { const target = resolve(state.vfs, ref); return { ref: target.ref, name: target.name, ...summarizeReport(target.bytes()) } },
    'behaviour.compare': compareBehaviour,
  },
}

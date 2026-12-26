/**
 * Every operation the workbench can ask for. Pure and synchronous: the Web Worker only forwards messages here, and
 * Node tests call it directly. `state` holds the evidence store of one open case.
 */
import { FormatError, encode, hexRows, indexOf, text, unhex } from './bytes.js'
import { decodeSteps } from './decode.js'
import { EvidenceStore } from './evidence.js'
import { digests, entropyBlocks, entropy, compareHash } from './hash.js'
import { LIMITS } from './limits.js'
import { compileFilter, correlate, countBy } from './logs.js'
import { docxText, embeddedMetadata } from './metadata.js'
import { collectTimeline, readerFor, records } from './records.js'
import { plugin } from './formats/index.js'
import { containerOf, sameRef } from './refs.js'
import { identify, looksText } from './signatures.js'
import { extractStrings, findIndicators } from './strings.js'
import { bodyfile, histogram } from './timeline.js'
import { interpretNumber, toUtc } from './time.js'
import { createVfs, entryRef, invalidate, list, openContainer, publicEntry, resolve } from './vfs.js'
import { readZip } from './zip.js'

export const createState = () => ({ store: null, vfs: null })
const slicePage = (rows, { offset = 0, limit = 500 } = {}) => rows.slice(offset, offset + Math.min(limit, LIMITS.rows))

/** Operations that read evidence content. The case log records them; scoring looks for them. */
export const OPS = {
  /** Loads a pack: every manifest item must be present, and its bytes must match the manifest SHA-256. */
  'case.open'(state, { manifest, pack }) {
    if (pack.length > LIMITS.packBytes) throw new Error('This evidence pack is larger than the supported limit')
    const entries = new Map(readZip(pack).entries.map(entry => [entry.path.slice(1), entry]))
    const store = new EvidenceStore(manifest.id), damaged = []
    for (const item of manifest.evidence) {
      const entry = entries.get(item.path)
      if (!entry) throw new Error(`The evidence pack has no ${item.path}`)
      store.load(item, entry.read())
      const { sha256 } = store.verify(item.id)
      if (sha256 !== item.sha256) damaged.push(item.id)
    }
    if (damaged.length) throw new Error(`The downloaded pack is damaged: ${damaged.join(', ')} does not match the published manifest`)
    state.store = store; state.vfs = createVfs(store)
    return store.ids().map(id => store.describe(id))
  },
  'evidence.list': state => ({ original: state.store.ids().map(id => state.store.describe(id)), derived: state.store.derived() }),
  'evidence.verify': (state, { ref }) => state.store.verify(ref),
  'evidence.copy'(state, { ref }) { invalidate(state.vfs, ref); return state.store.makeCopy(ref) },
  'evidence.verifyCopy': (state, { ref }) => state.store.verifyCopy(ref),
  /** Changes bytes of the working copy only. There is no operation that writes to an original. */
  'evidence.editCopy'(state, { ref, offset, bytes }) { const result = state.store.editCopy(ref, offset, Uint8Array.from(bytes)); invalidate(state.vfs, ref); return result },

  'fs.list': (state, { ref }) => list(state.vfs, ref),
  'fs.stat'(state, { ref }) {
    const target = resolve(state.vfs, ref)
    if (target.dir) return { ref: target.ref, name: target.name, dir: true, entry: publicEntry(target.entry) }
    let bytes
    // The name, times and size of a deleted file can outlive its content. The entry is still evidence, so it is shown without it.
    try { bytes = target.bytes() } catch (error) {
      if (!target.entry || !(error instanceof FormatError)) throw error
      return { ref: target.ref, name: target.name, dir: false, size: target.size, kind: { ...identify(new Uint8Array(0), target.name), type: 'data', label: 'Content not available' }, entry: publicEntry(target.entry), metadata: [], container: null, text: false, views: [], problem: error.message }
    }
    const kind = identify(bytes, target.name)
    let metadata = [], problem = null
    try { metadata = embeddedMetadata(bytes, kind.type) } catch (error) { problem = error.message }
    let container = null
    try { container = openContainer(state.vfs, target.ref) } catch (error) { problem = error.message }
    return { ref: target.ref, name: target.name, dir: false, size: bytes.length, kind, entry: target.entry ? publicEntry(target.entry) : null, metadata, container: container ? { type: container.type, label: container.label, info: container.info, warnings: container.warnings, entries: container.entries.filter(entry => !entry.implied).length } : null, text: looksText(bytes) || kind.type === 'docx', views: [...new Set([...(readerFor(kind.type) ? ['records'] : []), ...(plugin('views', target.type ?? kind.type) ?? [])])], problem }
  },
  'fs.read'(state, { ref, offset = 0, length = 4096 }) {
    const bytes = resolve(state.vfs, ref).bytes(), from = Math.max(0, Math.min(offset, bytes.length)), part = bytes.slice(from, from + Math.min(length, LIMITS.sliceBytes))
    return { offset: from, size: bytes.length, rows: hexRows(part, from) }
  },
  'fs.text'(state, { ref }) {
    const target = resolve(state.vfs, ref), bytes = target.bytes(), kind = identify(bytes, target.name)
    const value = kind.type === 'docx' ? docxText(bytes) : text(bytes.subarray(0, LIMITS.textBytes))
    return { text: value, truncated: bytes.length > LIMITS.textBytes, type: kind.type }
  },
  'fs.hash'(state, { ref }) { const bytes = resolve(state.vfs, ref).bytes(); return { ref: containerOf(ref), size: bytes.length, ...digests(bytes) } },
  /** Hashes every file of a container: the way to search by content instead of by name. */
  'fs.hashAll'(state, { ref, limit = 2000 }) {
    const container = openContainer(state.vfs, ref)
    if (!container) { const bytes = resolve(state.vfs, ref).bytes(); return { rows: [{ ref: containerOf(ref), path: resolve(state.vfs, ref).name, size: bytes.length, ...digests(bytes) }], skipped: 0 } }
    const files = container.entries.filter(entry => !entry.dir && !entry.implied), rows = []
    let budget = LIMITS.inflatedBytes
    for (const entry of files.slice(0, limit)) {
      try {
        if ((budget -= entry.size) < 0) break
        const bytes = entry.read()
        rows.push({ ref: entryRef(container, entry), path: entry.path, deleted: Boolean(entry.deleted), size: bytes.length, ...digests(bytes) })
      } catch (error) { rows.push({ ref: entryRef(container, entry), path: entry.path, deleted: Boolean(entry.deleted), size: entry.size, problem: error.message }) }
    }
    return { rows, skipped: files.length - rows.length }
  },
  /** Byte offsets of a pattern given as text or as hexadecimal. */
  'fs.find'(state, { ref, query, mode = 'text', limit = 200 }) {
    const needle = mode === 'hex' ? unhex(String(query).replace(/[\s:]|0x/gi, '')) : encode(String(query))
    if (!needle.length) return { offsets: [], more: false }
    const bytes = resolve(state.vfs, ref).bytes(), offsets = []
    let at = indexOf(bytes, needle, 0)
    while (at >= 0 && offsets.length <= limit) { offsets.push(at); at = indexOf(bytes, needle, at + 1) }
    return { offsets: offsets.slice(0, limit), more: offsets.length > limit }
  },
  'fs.strings'(state, { ref, min, query = '' }) {
    const result = extractStrings(resolve(state.vfs, ref).bytes(), { min }), needle = query.toLowerCase()
    return { ...result, strings: result.strings.filter(item => !needle || item.value.toLowerCase().includes(needle)), indicators: findIndicators(result.strings) }
  },
  'fs.entropy'(state, { ref }) { const bytes = resolve(state.vfs, ref).bytes(); return { overall: entropy(bytes), blocks: entropyBlocks(bytes) } },
  /** Takes a file out of its container as a derived artifact with its own hash. */
  'fs.extract'(state, { ref, method = 'Logical export' }) { const target = resolve(state.vfs, ref); return state.store.addDerived({ parent: target.ref, name: target.name, method, data: target.bytes() }) },
  'fs.download'(state, { ref }) { const target = resolve(state.vfs, ref); return { name: target.name, bytes: target.bytes().slice() } },
  'fs.bodyfile': (state, { ref }) => ({ text: bodyfile(openContainer(state.vfs, ref)?.entries.filter(entry => !entry.implied) ?? []) }),

  'records.open'(state, { ref, query = '', offset, limit, year, clock = null, type }) {
    const view = records(state.vfs, ref, { year, type })
    if (!view) return null
    const test = compileFilter(query)
    const rows = view.rows.filter(row => test({ fields: row.cells, text: row.raw ?? `${row.text} ${Object.values(row.cells).join(' ')}` }))
    return { ...view, total: view.rows.length, matched: rows.length, rows: slicePage(rows, { offset, limit }).map(row => ({ ...row, utc: toUtc(row.stamp, clock ?? {})?.iso ?? null, ms: toUtc(row.stamp, clock ?? {})?.ms ?? null })) }
  },
  /** Position of one record, so a view can page to it. */
  'records.locate'(state, { ref, record, year, type }) { return { index: records(state.vfs, ref, { year, type })?.rows.findIndex(row => sameRef(row.ref, record)) ?? -1 } },
  'records.count'(state, { ref, field, query = '', year }) {
    const view = records(state.vfs, ref, { year }), test = compileFilter(query)
    return countBy(view.rows.filter(row => test({ fields: row.cells, text: row.raw ?? row.text })).map(row => ({ fields: row.cells })), field)
  },
  'records.correlate'(state, { refs, rule, clocks = {} }) {
    const rows = refs.flatMap(ref => { const clock = clocks[ref.slice(0, 6)] ?? {}; return (records(state.vfs, ref, { year: clock.year })?.rows ?? []).map((row, line) => ({ ref: row.ref, line, fields: row.cells, text: row.raw ?? row.text, ms: toUtc(row.stamp, clock)?.ms ?? null })) })
    return correlate(rows, rule).map(({ group, count, from, to, followed }) => ({ group, count, from: { ref: from.ref, ms: from.ms, text: from.text }, to: { ref: to.ref, ms: to.ms, text: to.text }, followed: followed ? { ref: followed.ref, ms: followed.ms, text: followed.text } : null }))
  },
  'timeline.collect'(state, { refs, clocks }) { const result = collectTimeline(state.vfs, refs, clocks); return { ...result, events: result.events.slice(0, LIMITS.records), total: result.events.length, histogram: histogram(result.events) } },
  /** Decoder steps on a typed value, on one field of a record (`match` keeps a part of it) or on a byte range. */
  'decode.run'(state, { input = '', ref, record, field, match, offset = 0, length = LIMITS.textBytes, year, steps = [] }) {
    if (!ref) return decodeSteps(input, steps)
    if (!record) return decodeSteps(resolve(state.vfs, ref).bytes().slice(offset, offset + length), steps)
    const row = records(state.vfs, ref, { year })?.rows.find(item => sameRef(item.ref, record))
    if (!row) throw new Error(`${record} does not exist`)
    const value = String(row.cells[field] ?? row.raw ?? row.text)
    return decodeSteps(match ? new RegExp(match).exec(value)?.[1] ?? '' : value, steps)
  },
  'hash.compare': (_, { expected, actual }) => compareHash(expected, actual),
  'time.interpret': (_, { value }) => interpretNumber(value),
}

/** Runs one operation. Unknown names and missing cases are errors, never silent no-ops. */
export function dispatch(state, op, args = {}) {
  const run = Object.hasOwn(OPS, op) ? OPS[op] : plugin('ops', op)
  if (!run) throw new Error(`Unknown operation ${op}`)
  if (!state.store && !['case.open', 'hash.compare', 'time.interpret', 'decode.run'].includes(op)) throw new Error('Open a case first')
  return run(state, args)
}

/**
 * Reads part of a result; used by ground-truth proofs. `path` is an array of keys. A key such as `id=L12` picks the
 * array item whose field has that value, and `-1` is the last item. Keys may contain dots.
 */
export function pick(value, path = []) {
  return path.reduce((item, key) => {
    if (item === null || item === undefined) return undefined
    if (Array.isArray(item) && typeof key === 'string' && key.includes('=')) { const at = key.indexOf('='); return item.find(row => String(row[key.slice(0, at)]) === key.slice(at + 1)) }
    return key === -1 ? item.at(-1) : item[key]
  }, value)
}

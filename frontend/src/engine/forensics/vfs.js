/**
 * Virtual evidence filesystem. Any reference resolves through nested containers (image, partition, volume,
 * archive, backup, layer) to bytes, whatever the evidence item is. Parsed containers are cached per reference.
 */
import { FormatError } from './bytes.js'
import { gunzip } from './inflate.js'
import { identify } from './signatures.js'
import { isTar, readCpio, readTar } from './tar.js'
import { readZip } from './zip.js'
import { childRef, formatRef, parseRef } from './refs.js'
import { LIMITS } from './limits.js'
import { plugin } from './formats/index.js'

/** type -> (bytes, name) => { label, entries, info, warnings } */
export const OPENERS = {
  zip: bytes => ({ label: 'ZIP archive', ...readZip(bytes) }),
  tar: bytes => ({ label: 'tar archive', ...readTar(bytes) }),
  cpio: bytes => ({ label: 'cpio archive', ...readCpio(bytes) }),
  gzip: (bytes, name) => {
    const inner = gunzip(bytes), warnings = inner.checksumOk === false ? ['The gzip CRC-32 does not match its data'] : []
    if (isTar(inner.data)) { const tar = readTar(inner.data); return { label: 'gzip-compressed tar archive', ...tar, warnings: [...warnings, ...tar.warnings] } }
    const path = `/${inner.name ?? (String(name).split('/').pop().replace(/\.gz$/i, '') || 'data')}`
    return { label: 'gzip data', warnings, entries: [{ path, dir: false, size: inner.data.length, times: {}, read: () => inner.data }] }
  },
}
for (const type of ['docx', 'xlsx', 'apk']) OPENERS[type] = OPENERS.zip

export function createVfs(store) { return { store, cache: new Map() } }
export function invalidate(vfs, evidenceId) { for (const key of [...vfs.cache.keys()]) if (key === evidenceId || key.startsWith(`${evidenceId}:`)) vfs.cache.delete(key) }

/** Metadata safe to hand to the UI: no functions, no bytes. */
export const publicEntry = entry => Object.fromEntries(Object.entries(entry).filter(([, value]) => typeof value !== 'function' && !(value instanceof Uint8Array)))

/** Adds parent directories an archive only implies, so a tree has no gaps. */
function withParents(entries) {
  const known = new Set(entries.map(entry => entry.path)), extra = []
  for (const entry of entries) {
    const parts = entry.path.split('/')
    for (let i = 2; i < parts.length; i++) { const path = parts.slice(0, i).join('/'); if (!known.has(path)) { known.add(path); extra.push({ path, dir: true, size: 0, times: {}, implied: true, read: () => new Uint8Array(0) }) } }
  }
  return [...entries, ...extra]
}

/**
 * Opens bytes with the opener for their type. Openers get `{ open }`, so an image wrapper (E01, VMDK, VHDX, a compressed
 * file) can decode its payload and hand it on: `EV-001:/p1:/file` then works whatever the evidence format is.
 */
export function openBytes(bytes, name, type = null, depth = 0) {
  const kind = type ?? identify(bytes, name).type
  const open = Object.hasOwn(OPENERS, kind) ? OPENERS[kind] : plugin('openers', kind)
  if (!open || depth > LIMITS.depth) return { kind, opened: null }
  return { kind, opened: open(bytes, name, { open: (data, innerName = name, innerType = null) => openBytes(data, innerName, innerType, depth + 1).opened }) ?? null }
}

/** The parsed container at `ref`, or null when the data is not a container. */
export function openContainer(vfs, ref) {
  const key = formatRef({ ...parseRef(ref), record: null })
  if (vfs.cache.has(key)) return vfs.cache.get(key)
  const target = resolve(vfs, key), bytes = target.bytes()
  const { kind, opened } = openBytes(bytes, target.name, target.type)
  let container = null
  if (opened) {
    const entries = withParents(opened.entries), byPath = new Map()
    for (const entry of entries) {
      entry.name = entry.path.split('/').pop()
      if (entry.deleted && entry.id !== undefined) byPath.set(`${entry.path}#${entry.id}`, entry)
      else { byPath.set(entry.path, entry); if (entry.id !== undefined) byPath.set(`${entry.path}#${entry.id}`, entry) }
    }
    container = { ref: key, type: opened.type ?? kind, label: opened.label, info: opened.info ?? {}, warnings: opened.warnings ?? [], entries, byPath, extra: opened.extra ?? {} }
  }
  vfs.cache.set(key, container)
  return container
}

/** `{ ref, name, dir, size, entry, type, bytes() }` for a reference (records are ignored here). */
export function resolve(vfs, ref) {
  const parsed = parseRef(ref)
  if (!parsed) throw new FormatError(`"${ref}" is not an evidence reference`)
  if (parsed.steps.length > LIMITS.depth) throw new FormatError('Containers are nested too deeply')
  if (!parsed.steps.length) {
    const item = vfs.store.isDerived(parsed.evidence) ? vfs.store.derived().find(entry => entry.id === parsed.evidence) : vfs.store.item(parsed.evidence)
    return { ref: parsed.evidence, name: item.name, dir: false, size: item.size, entry: null, type: null, bytes: () => vfs.store.bytes(parsed.evidence) }
  }
  const path = parsed.steps.at(-1), parentRef = formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) })
  const container = openContainer(vfs, parentRef)
  if (!container) throw new FormatError(`${parentRef} is not a container this workbench can open`)
  // A name can contain `#`. What follows it is part of the name when no entry has the shorter one.
  const plain = container.byPath.get(parsed.entry !== null ? `${path}#${parsed.entry}` : path), whole = plain || parsed.record === null ? null : container.byPath.get(`${path}#${parsed.record}`), entry = plain ?? whole
  if (!entry) throw new FormatError(`${path} does not exist in ${parentRef}`)
  return { ref: whole ? childRef(parentRef, entry.path) : formatRef({ ...parsed, record: null }), name: entry.name, dir: Boolean(entry.dir), size: entry.size, entry, type: entry.open ?? null, bytes: () => entry.read() }
}

export function entryRef(container, entry) { return childRef(container.ref, entry.path, entry.deleted && entry.id !== undefined ? entry.id : null) }

/** Flat listing of a container with a reference per entry. */
export function list(vfs, ref) {
  const container = openContainer(vfs, ref)
  if (!container) return null
  return { ref: container.ref, type: container.type, label: container.label, info: container.info, warnings: container.warnings, entries: container.entries.map(entry => ({ ...publicEntry(entry), ref: entryRef(container, entry) })) }
}

/** Walks every file below `ref`, opening nested containers up to `depth`. `visit(target)` gets resolved files. */
export function walk(vfs, ref, visit, depth = 3) {
  const container = openContainer(vfs, ref)
  if (!container) { visit(resolve(vfs, ref)); return }
  for (const entry of container.entries) {
    if (entry.dir) continue
    const child = entryRef(container, entry)
    let nested = null
    if (depth > 0) { try { nested = openContainer(vfs, child) } catch { nested = null } }
    if (nested && !['docx', 'xlsx', 'apk'].includes(nested.type)) walk(vfs, child, visit, depth - 1)
    else { const target = resolve(vfs, child); visit(target) }
  }
}

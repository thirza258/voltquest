/** Operations of the registry viewer: browse keys, read values and their bytes, search, and find where a record sits in the tree. */
import { FormatError, hexRows } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { parseRef } from '../refs.js'
import { resolve } from '../vfs.js'
import { decodeKey } from './windows-artifacts.js'
import { Hive, hiveKind, keyRow, valueRow } from './windows-regf.js'

const childrenOf = (hive, key) => key === hive.root && hive.lost ? [...key.children, hive.lost] : key.children
const valuesOf = (hive, key) => [...(key.deleted ? key.values : hive.values(key)), ...key.removed]
/** Keys and values as the viewer needs them. `summary` and `kind` are those of the table row, `at` is an offset in the file. */
function publicKey(hive, key, ref) {
  const { cells, kind, text } = keyRow(key)
  return { ref: `${ref}#${key.id}`, id: key.id, name: key.name || '(root)', path: key.path, written: key.written, deleted: key.deleted, children: childrenOf(hive, key).length, values: valuesOf(hive, key).length, decoded: cells.Decoded, kind, summary: text, at: key.offset === undefined ? null : 4096 + key.offset }
}
function publicValue(hive, value, ref) {
  const { cells, stamp, kind, text } = valueRow(hive, value), { decoded, note } = hive.describe(value)
  return { ref: `${ref}#${value.id}`, id: value.id, name: cells.Value, type: cells.Type, text: cells.Data, decoded, note, stamp, size: hive.data(value).data.length, statedSize: value.size, deleted: value.deleted, kind, summary: text }
}
/** The part of a long text around the match, so that a result list can show why the item was found. */
function excerpt(text, needle) {
  if (text.length <= 300) return text
  const from = Math.max(0, text.toLowerCase().indexOf(needle) - 80), to = from + 300
  return `${from ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`
}
const page = (list, offset, limit) => { const from = Math.max(0, Math.floor(offset) || 0); return list.slice(from, from + Math.min(LIMITS.rows, Math.max(0, limit))) }

/** The parsed hive of a reference. The container cache keeps it until the working copy is edited. */
function hiveAt(state, ref) {
  const target = resolve(state.vfs, ref), slot = `${target.ref}:registry`
  if (!state.vfs.cache.has(slot)) { const hive = new Hive(target.bytes()); hive.identify(); state.vfs.cache.set(slot, hive) }
  return { hive: state.vfs.cache.get(slot), base: target.ref }
}
/** A key by record (`key/Software\\Vendor`, or a full reference) or by path. Windows ignores case in paths, so does this. */
function find(hive, { record, path }) {
  if (record) {
    const id = /^(?:EV|DV)-\d{3}/.test(record) ? parseRef(record)?.record : record, item = hive.records.get(id)
    if (!item) throw new FormatError(`${record} does not exist in this hive`)
    return item.dataOffset === undefined ? { key: item, value: null } : { key: item.key ?? hive.lost, value: item }
  }
  const key = hive.byPath.get(String(path ?? '').replace(/^\\+|\\+$/g, '').toLowerCase())
  if (!key) throw new FormatError(`The key ${path} does not exist in this hive`)
  return { key, value: null }
}

export const registryOps = {
  /** Subkeys of one key; without `path` and `record`, those of the root. */
  'registry.keys'(state, { ref, path, record, offset = 0, limit = LIMITS.rows }) {
    const { hive, base } = hiveAt(state, ref), { key } = find(hive, { path, record }), children = childrenOf(hive, key)
    return { ref: base, hive: hiveKind(hive.root, hive.name), storedName: hive.name, format: hive.format, written: hive.written, warnings: hive.warnings, key: publicKey(hive, key, base), keys: page(children, offset, limit).map(child => publicKey(hive, child, base)), total: children.length }
  },
  /** Values of one key with type, text, meaning and a stored time if there is one. Deleted values are marked. */
  'registry.values'(state, { ref, path, record, offset = 0, limit = 500 }) {
    const { hive, base } = hiveAt(state, ref), { key } = find(hive, { path, record }), values = valuesOf(hive, key)
    return { ref: base, key: publicKey(hive, key, base), values: page(values, offset, limit).map(value => publicValue(hive, value, base)), total: values.length }
  },
  /** Raw bytes of one value. `at` is the place of its first byte in the file; with more than one part the data continues elsewhere. */
  'registry.data'(state, { ref, record, offset = 0, length = 4096 }) {
    const { hive, base } = hiveAt(state, ref), { value } = find(hive, { record })
    if (!value) throw new FormatError(`${record} is a key, and only values have data`)
    const { data, note, at, parts } = hive.data(value), from = Math.max(0, Math.min(Math.floor(offset) || 0, data.length))
    return { ref: `${base}#${value.id}`, size: data.length, at, parts, note, rows: hexRows(data.slice(from, from + Math.min(length, LIMITS.sliceBytes)), from) }
  },
  /** Finds text in key names, value names, data and decoded data. */
  'registry.search'(state, { ref, query, limit = 200 }) {
    const { hive, base } = hiveAt(state, ref), needle = String(query ?? '').trim().toLowerCase(), matches = [], { keys, orphans } = hive.recover()
    if (!needle) return { matches, more: false }
    const has = text => text.toLowerCase().includes(needle)
    const add = (item, type, path, name, text) => { matches.push({ ref: `${base}#${item.id}`, id: item.id, type, path, name, text, deleted: item.deleted }); return matches.length > limit }
    const scan = value => { const { name, text, decoded } = hive.describe(value); return (has(name) || has(text) || has(decoded)) && add(value, 'value', value.key?.path ?? '?', name, excerpt(decoded && !has(text) ? decoded : text, needle)) }
    const search = () => {
      for (const key of [...hive.keys, ...keys]) { if (has(key.name) && add(key, 'key', key.path, key.name, decodeKey(key.path))) return; for (const value of valuesOf(hive, key)) if (scan(value)) return }
      for (const value of orphans) if (scan(value)) return
    }
    search()
    return { matches: matches.slice(0, limit), more: matches.length > limit }
  },
  /**
   * Where a record sits in the tree: `trail` holds the keys from the root down to the wanted one, each with its position under
   * the key before it. `value` and `index` name the value and its position when the record is a value.
   */
  'registry.locate'(state, { ref, record }) {
    const { hive } = hiveAt(state, ref), { key, value } = find(hive, { record }), trail = []
    for (let at = key; at;) {
      const parent = at.parent ?? (at === hive.root ? null : hive.lost?.children.includes(at) ? hive.lost : hive.root)
      trail.unshift({ id: at.id, index: parent ? childrenOf(hive, parent).indexOf(at) : 0 }); at = parent
    }
    return { key: key.id, value: value?.id ?? null, index: value ? valuesOf(hive, key).indexOf(value) : -1, trail }
  },
}

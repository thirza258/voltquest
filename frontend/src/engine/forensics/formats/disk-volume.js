/**
 * Shared by the FAT, NTFS and ext4 readers: clusters and extents, free space, what can be said about deleted content, and
 * the virtual entries. A reader fills in `space` and `nodes`; `finish` turns them into the opener result of vfs.js.
 *
 * - space: `{ unit, first, count, origin, used(cluster) }`, where `origin` is the byte offset of cluster `first`
 * - node:  `{ entry, runs: [{ cluster, count }], size, resident, tail? }`; `cluster: null` is a sparse run that reads as zeros,
 *   `tail` is the slack of a file whose content lives inside its metadata record, and `claims` are the clusters a deleted
 *   entry probably had, when they differ from the ones its content is read from
 *
 * All offsets are bytes from the start of the volume. The position in the disk image is added by the ops, which know the partition.
 */
import { FormatError, need } from '../bytes.js'
import { LIMITS } from '../limits.js'

export const offsetOf = (space, cluster) => space.origin + (cluster - space.first) * space.unit
export const inVolume = (space, run) => run.cluster >= space.first && run.cluster + run.count <= space.first + space.count
export const totalOf = extents => extents.reduce((sum, extent) => sum + extent.length, 0)

/** Cluster runs as byte extents, cut to `size`. Sparse runs keep `offset: null`. */
export function extentsOf(space, runs, size = Infinity) {
  const out = []
  let left = size
  for (const run of runs) {
    const length = Math.min(left, run.count * space.unit)
    if (length <= 0) break
    out.push({ offset: run.cluster === null ? null : offsetOf(space, run.cluster), length })
    left -= length
  }
  return out
}

/** `size` bytes of `extents` from byte `skip` on, as extents. */
export function part(extents, skip, size = Infinity) {
  const out = []
  for (const { offset, length } of extents) {
    const cut = Math.min(length, skip), take = Math.min(length - cut, size)
    skip -= cut; size -= take
    if (take > 0) out.push({ offset: offset === null ? null : offset + cut, length: take })
  }
  return out
}

/** Content of extents as a fresh array; `valid` limits the bytes that were really written (NTFS initialized size). */
export function readExtents(bytes, extents, size = totalOf(extents), valid = size) {
  if (size > LIMITS.inflatedBytes) throw new FormatError(`This file declares ${size} bytes, more than the ${LIMITS.inflatedBytes}-byte limit`)
  const total = totalOf(extents)
  if (total < size) throw new FormatError(`The clusters listed for this file hold ${total} of its ${size} bytes`)
  const out = new Uint8Array(size)
  let at = 0
  for (const { offset, length } of extents) {
    const take = Math.min(length, size - at)
    if (take <= 0) break
    if (offset !== null) { need(bytes, offset, take, 'file content'); out.set(bytes.subarray(offset, offset + take), at) }
    at += take
  }
  if (valid < size) out.fill(0, valid)
  return out
}

/** Runs of clusters for which `test` holds, as byte extents. */
export function clusterExtents(space, test) {
  const out = []
  for (let cluster = space.first, end = space.first + space.count; cluster < end; cluster++) {
    if (!test(cluster)) continue
    const offset = offsetOf(space, cluster), last = out.at(-1)
    if (last && last.offset + last.length === offset) last.length += space.unit
    else out.push({ offset, length: space.unit })
  }
  return out
}

/** Visits the clusters of a node that lie inside the volume. */
export function eachCluster(space, runs, visit) {
  for (const run of runs) {
    if (run.cluster === null) continue
    const from = Math.max(run.cluster, space.first), to = Math.min(run.cluster + run.count, space.first + space.count)
    for (let cluster = from; cluster < to; cluster++) visit(cluster)
  }
}

/** Slack of a file: bytes that are allocated to it but lie behind its end. */
export const slackOf = (space, node) => node.tail ?? (node.entry.dir ? [] : part(extentsOf(space, node.runs), node.size).filter(extent => extent.offset !== null))

const NOTES = {
  empty: 'The entry records no content.',
  sparse: 'The file is entirely sparse: it reads as zeros and occupies no clusters.',
  resident: 'The content is stored inside the metadata record, which has not been reused.',
  outside: 'The entry points outside this volume, so its content cannot be located.',
  free: 'All its clusters are still marked free. That is necessary but not proof: compare a hash or check the file structure.',
  shared: 'Its clusters are free, but another deleted entry lists some of them too. Only one of the two can be intact.',
  partial: 'Some of its clusters belong to other files now, so part of the content is gone.',
  overwritten: 'All its clusters belong to other files now. The bytes shown are the current content of those clusters.',
}
/** `recovery` and `recoveryNote` of a deleted entry, from the allocation map and from what other deleted entries claim. */
function judge(space, node, ghosts) {
  if (node.verdict) return node.verdict
  if (node.resident) return ['complete', NOTES.resident]
  if (node.runs.some(run => run.cluster !== null && !inVolume(space, run))) return ['unknown', NOTES.outside]
  let total = 0, reused = 0, shared = 0
  eachCluster(space, node.runs, cluster => { total++; if (space.used(cluster)) reused++; else if (ghosts[cluster - space.first] > 1) shared++ })
  if (!total) return ['complete', node.size ? NOTES.sparse : NOTES.empty]
  if (reused) return reused === total ? ['overwritten', NOTES.overwritten] : ['partial', NOTES.partial]
  if (shared) return ['unknown', NOTES.shared]
  return node.guess ?? ['complete', NOTES.free]
}

/**
 * The opener result. `regions` are metadata areas for the layout map; `detail(entry)` answers `disk.istat`.
 * Unallocated clusters become one virtual file whose `extents` lead back to positions in the volume.
 */
export function finish({ type, label, bytes, space, nodes, info, warnings, regions = [], extra = {}, virtual = [], detail }) {
  const ghosts = new Uint8Array(space.count)
  for (const node of nodes) if (node.entry.deleted && !node.alias) eachCluster(space, node.claims ?? node.runs, cluster => { const at = cluster - space.first; if (ghosts[at] < 255) ghosts[at]++ })
  for (const node of nodes) if (node.entry.deleted) [node.entry.recovery, node.entry.recoveryNote] = judge(space, node, ghosts)
  if (nodes.length > LIMITS.entries) { warnings.push(`Only the first ${LIMITS.entries} of ${nodes.length} entries are listed`); nodes.length = LIMITS.entries }
  // A reference must lead to one entry. A damaged volume can hold a path twice, and a file can have the name of a virtual entry.
  const taken = new Set(), free = clusterExtents(space, cluster => !space.used(cluster)), entries = nodes.map(node => node.entry)
  let repeated = 0
  for (const entry of entries) {
    if (entry.deleted) continue
    if (taken.has(entry.path)) { entry.path += ` (${entry.id})`; repeated++ }
    taken.add(entry.path)
  }
  if (repeated) warnings.push(`${count(repeated, 'entry has', 'entries have')} the same path as another one. The metadata address is added to the name.`)
  const add = ({ path, extents }) => {
    while (taken.has(path)) path += '-area'
    const entry = { path, dir: false, size: totalOf(extents), times: {}, virtual: true, extents, read: () => readExtents(bytes, extents) }
    entries.push(entry)
    return entry
  }
  for (const item of virtual) add(item)
  const unallocated = free.length ? add({ path: '/$Unallocated', extents: free }) : null
  return { type, label, info, warnings, entries, extra: { ...extra, type, bytes, space, regions, unallocated, ghosts, nodes: new Map(nodes.map(node => [node.entry, node])), detail } }
}

/** A path part must not contain `/`, and not end in `:`, because `:/` separates the parts of a reference. Both are shown as `_`. */
export const safeName = name => name.replaceAll('/', '_').replace(/:$/, '_') || '_'
/** Joins the flags whose bits are set. */
export const flagText = (value, table) => table.filter(([bit]) => value & bit).map(([, name]) => name).join(', ')
export const count = (value, one, many = `${one}s`) => `${value} ${value === 1 ? one : many}`

/** Collects repeated problems, so that a damaged volume gives one line per kind of damage instead of thousands. */
export function tally() {
  const seen = new Map()
  return {
    add(problem, example = '') { const item = seen.get(problem) ?? { times: 0, example }; item.times++; seen.set(problem, item) },
    lines: () => [...seen].map(([problem, { times, example }]) => `${problem}${example === '' ? '' : `: ${example}`}${times > 1 ? ` and ${count(times - 1, 'other')}` : ''}`),
  }
}

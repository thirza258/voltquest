/**
 * Operations for the disk viewer: `disk.layout`, `disk.istat`, `disk.slack`, `disk.carve` and `disk.carveExtract`.
 *
 * Offsets named `offset` count from the start of the volume (or of the searched data). `imageOffset` is the same position in the
 * evidence item, found by following every container on the way up; it is null when there is no fixed position, for example
 * inside a compressed archive.
 *
 * Evidence in an E01, VMDK or VHDX file works like a raw image: every operation reads the decoded disk (images-media.js,
 * images-ops.js), and `imageOffset` counts on that disk, not in the file.
 */
import { FormatError, hexRows, isZero } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { formatRef, parseRef } from '../refs.js'
import { entryRef, openContainer, resolve } from '../vfs.js'
import { carve } from './disk-carve.js'
import { eachCluster, extentsOf, part, readExtents, slackOf, totalOf } from './disk-volume.js'
import { byteText, elsewhere } from './images-media.js'
import { imageAt } from './images-ops.js'

const SECTOR = 512, SEGMENTS = 2000, PREVIEW = 4096
const KINDS = ['outside', 'metadata', 'allocated', 'unowned', 'unallocated', 'deleted', 'bad'], LABELS = { outside: 'Outside the file system', allocated: 'Files', unowned: 'Allocated, but no file lists it', unallocated: 'Free', deleted: 'Free, still listed by a deleted file' }

const orNull = read => { try { return read() } catch (error) { if (error instanceof FormatError) return null; throw error } }
/** The disk or volume at a reference. `/$Image`, the decoded disk of an E01, VMDK or VHDX, stands for the file it comes from. */
function open(state, ref) {
  const parsed = parseRef(ref), { entry } = resolve(state.vfs, ref), container = openContainer(state.vfs, entry?.image ? formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) }) : ref), image = container?.extra.image
  if (container?.extra.bytes && container.extra.regions) return container
  if (!image) throw new FormatError(`${ref} is not a disk or volume image`)
  if (!image.media) throw new FormatError(`${ref} cannot be decoded. ${image.problem ?? ''}`.trim())
  const missing = totalOf(elsewhere(image))
  if (missing) throw new FormatError(`${ref} does not hold a whole disk: ${byteText(missing)} are not in this file. ${image.parent ? 'It is a snapshot delta. Merge it with its parent disk first and open the result.' : 'Carving still works on the rest.'}`)
  throw new FormatError(`The disk inside ${ref} has no partition table and no FAT, NTFS or ext file system. Carving still works on it.`)
}
/** The same, or null: a file inside a volume is not a disk. */
const volumeAt = (state, ref) => orNull(() => open(state, ref))
/** True for an E01, VMDK or VHDX: positions on its decoded disk are not positions in the file. */
const isWrapped = (state, ref) => Boolean(orNull(() => openContainer(state.vfs, ref))?.extra.image)

/** Bytes to search: the decoded disk of an E01, VMDK or VHDX, and everything else as it is stored. */
function source(state, ref) {
  const image = imageAt(state, ref), missing = totalOf(elsewhere(image)), notes = []
  if (!image.media) throw new FormatError(`${image.ref} cannot be decoded. ${image.problem ?? ''}`.trim())
  if (missing) notes.push(`${byteText(missing)} of this disk are not in the file and were searched as zeros${image.parent ? ', because its parent disk has them' : ''}. A file that reaches into them looks damaged.`)
  if (image.damaged.length) notes.push('Some parts of the image file are damaged, so files found there may be incomplete.')
  return { bytes: image.media, notes }
}

/** Position in the evidence item of byte `offset` of what a reference names. Each container on the way up adds its own part. */
function locator(state, ref) {
  const { evidence, steps, entry } = parseRef(ref), chain = []
  for (let i = steps.length; i > 0; i--) {
    const at = formatRef({ evidence, steps: steps.slice(0, i), entry: i === steps.length ? entry : null }), target = resolve(state.vfs, at).entry
    if (!target.image) chain.push(isWrapped(state, at) ? [] : target.extents ?? [])
  }
  return offset => chain.reduce((at, extents) => at === null ? null : part(extents, at, 1)[0]?.offset ?? null, offset)
}
const placed = (at, extents) => extents.map(({ offset, length }) => ({ offset, length, imageOffset: offset === null ? null : at(offset) }))

function volumeLayout(container) {
  const { bytes, space, regions, ghosts, nodes } = container.extra, sectors = Math.ceil(bytes.length / SECTOR), kinds = new Uint8Array(sectors), names = new Uint16Array(sectors), labels = ['', 'Files', LABELS.unowned, LABELS.unallocated, LABELS.deleted]
  const paint = (offset, length, kind, name) => { const from = Math.floor(offset / SECTOR), to = Math.min(sectors, Math.ceil((offset + length) / SECTOR)); kinds.fill(kind, from, to); names.fill(name, from, to) }
  const owned = new Uint8Array(space.count)
  for (const node of nodes.values()) if (!node.entry.deleted || node.entry.allocated) eachCluster(space, node.runs, cluster => { owned[cluster - space.first] = 1 })
  for (let i = 0; i < space.count; i++) {
    const kind = space.used(space.first + i) ? owned[i] ? 2 : 3 : ghosts[i] ? 5 : 4
    paint(space.origin + i * space.unit, space.unit, kind, kind - 1)
  }
  for (const { label, kind, extents } of regions) {
    let name = labels.indexOf(label)
    if (name < 0) name = labels.push(label) - 1
    for (const { offset, length } of extents) if (offset < bytes.length) paint(offset, Math.min(length, bytes.length - offset), kind === 'bad' ? 6 : 1, name)
  }
  const segments = [], totals = Object.fromEntries(KINDS.map(kind => [kind, 0]))
  let more = 0
  for (let from = 0, to; from < sectors; from = to) {
    to = from + 1
    while (to < sectors && kinds[to] === kinds[from] && names[to] === names[from]) to++
    const kind = KINDS[kinds[from]], offset = from * SECTOR, length = Math.min(to * SECTOR, bytes.length) - offset
    totals[kind] += length
    if (segments.length < SEGMENTS) segments.push({ kind, label: labels[names[from]] || LABELS[kind], offset, length }); else more += length
  }
  if (more) segments.push({ kind: 'more', label: 'Not listed: too many segments', offset: bytes.length - more, length: more })
  const slack = { files: 0, bytes: 0, used: 0 }
  for (const node of nodes.values()) {
    if (node.entry.deleted) continue
    const extents = slackOf(space, node), length = totalOf(extents)
    if (!length) continue
    slack.files++; slack.bytes += length
    if (extents.some(({ offset, length: size }) => !isZero(bytes.subarray(offset, offset + size)))) slack.used++
  }
  return { segments, totals, slack }
}

function layout(state, { ref }) {
  const container = open(state, ref), { bytes, space, regions, sector } = container.extra, at = locator(state, container.ref), area = entry => ({ ref: entryRef(container, entry), label: entry.path, size: entry.size }), whole = { ref: container.ref, label: '', size: bytes.length }
  // The Hex tab of an E01, VMDK or VHDX shows the file, so positions on its disk need the reference of the decoded disk.
  const medium = container.entries.find(entry => entry.image), base = { ref: container.ref, type: container.extra.type, label: container.label, size: bytes.length, unit: space?.unit ?? sector, decoded: medium ? entryRef(container, medium) : null }
  if (space) {
    const { segments, totals, slack } = volumeLayout(container)
    return { ...base, level: 'volume', segments: segments.map(item => ({ ...item, imageOffset: at(item.offset) })), totals, slack, areas: [...(container.extra.unallocated ? [area(container.extra.unallocated)] : []), whole] }
  }
  const segments = regions.flatMap(({ kind, label, path, blank, extents }) => {
    const entry = path ? container.byPath.get(path) : null, detail = entry ? [entry.partitionType, entry.partitionName, entry.fileSystem].filter(Boolean).join(' · ') : ''
    return extents.map(({ offset, length }) => ({ kind, label, offset, length, imageOffset: at(offset), ref: entry ? entryRef(container, entry) : null, detail, blank }))
  }).sort((a, b) => a.offset - b.offset || a.length - b.length)
  const totals = {}
  for (const { kind, length } of segments) totals[kind] = (totals[kind] ?? 0) + length
  return { ...base, level: 'disk', segments, totals, slack: null, areas: [...container.entries.filter(entry => entry.content === 'has data').map(area), whole] }
}

/** The node behind a reference to a file, or behind an id in a volume: `64-2`, `64` (MFT record), an inode, a FAT directory slot. */
function nodeAt(state, ref, id = null) {
  const parsed = parseRef(ref)
  if (!parsed) throw new FormatError(`"${ref}" is not an evidence reference`)
  if (id !== null && id !== '') {
    const container = open(state, ref), wanted = String(id).trim()
    if (!container.extra.nodes) throw new FormatError(`${ref} is a partitioned disk. Metadata addresses belong to its volumes, so choose one of them.`)
    const same = [...container.extra.nodes.values()].filter(({ entry }) => entry.id !== undefined && !entry.streamOf && (entry.id === wanted || entry.id.split('-')[0] === wanted)), node = same.find(item => !item.entry.deleted) ?? same[0] ?? container.extra.lookup?.(wanted)
    if (!node) throw new FormatError(`There is no entry with the address ${wanted} in ${container.ref}`)
    return { container, node }
  }
  const container = parsed.steps.length ? volumeAt(state, formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) })) : null, node = container?.extra.nodes?.get(resolve(state.vfs, ref).entry)
  if (!node) throw new FormatError(`${ref} is not a file or directory of a volume`)
  return { container, node }
}

function istat(state, { ref, id = null }) {
  const { container, node } = nodeAt(state, ref, id), { entry } = node, { bytes, space, detail } = container.extra, at = locator(state, container.ref), found = detail(node), slack = slackOf(space, node), raw = readExtents(bytes, found.record), place = item => ({ ...item, imageOffset: item.offset === null ? null : at(item.offset) })
  return {
    ref: container.byPath.get(entry.path) === entry || entry.deleted ? entryRef(container, entry) : container.ref, volume: container.ref, type: container.extra.type, path: entry.path, id: entry.id, size: entry.size, deleted: Boolean(entry.deleted), allocated: Boolean(entry.allocated), recovery: entry.recovery ?? null, recoveryNote: entry.recoveryNote ?? null, foundIn: entry.foundIn ?? null,
    facts: Object.entries(found.facts).filter(([, value]) => value !== '').map(([name, value]) => ({ name, value })),
    times: found.times.map(({ source: from, name = '', ...times }) => ({ source: from, name, created: times.created ?? null, modified: times.modified ?? null, changed: times.changed ?? null, accessed: times.accessed ?? null, ...(times.deleted ? { deleted: times.deleted } : {}) })),
    attributes: found.attributes.map(item => ({ ...item, runs: item.runs.slice(0, 500).map(place), moreRuns: Math.max(0, item.runs.length - 500) })),
    record: placed(at, found.record), recordRows: found.record.length ? hexRows(raw.subarray(0, PREVIEW), found.record[0].offset) : [], remnants: (found.remnants ?? []).slice(0, 500).map(place), versions: (found.versions ?? []).slice(0, 200).map(place), slack: { size: totalOf(slack), used: slack.some(({ offset, length }) => !isZero(bytes.subarray(offset, offset + length))) },
  }
}

const readable = raw => Array.from(raw.subarray(0, 160), byte => byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '\0').join('').split(/\0+/).filter(Boolean).join(' … ')
/**
 * Slack of one file: the rest of its last sector, which systems fill with zeros, and the sectors behind it, which keep what was
 * there before. For content inside a metadata record it is the unused rest of that record. A volume reference lists all files
 * whose slack is not empty.
 */
function slack(state, { ref }) {
  const volume = volumeAt(state, ref)
  if (volume) {
    if (!volume.extra.nodes) throw new FormatError(`${ref} is a partitioned disk. Choose one of its volumes.`)
    const { bytes, space, nodes } = volume.extra, files = []
    for (const node of nodes.values()) {
      const extents = node.entry.deleted ? [] : slackOf(space, node), length = totalOf(extents)
      if (!length || length > LIMITS.inflatedBytes) continue
      const raw = readExtents(bytes, extents), used = raw.reduce((sum, byte) => sum + (byte ? 1 : 0), 0)
      if (used) files.push({ ref: entryRef(volume, node.entry), path: node.entry.path, size: node.entry.size, length, used, inside: Boolean(node.resident), preview: readable(raw.subarray(raw.findIndex(byte => byte))) })
    }
    return { ref: volume.ref, level: 'volume', files: files.slice(0, LIMITS.rows), more: Math.max(0, files.length - LIMITS.rows) }
  }
  const { container, node } = nodeAt(state, ref), { bytes, space } = container.extra, extents = slackOf(space, node), raw = readExtents(bytes, extents), at = locator(state, container.ref), padding = node.resident ? 0 : Math.min(raw.length, (SECTOR - node.size % SECTOR) % SECTOR)
  return {
    ref: entryRef(container, node.entry), level: 'file', path: node.entry.path, size: node.size, inside: Boolean(node.resident), length: raw.length, padding, extents: placed(at, extents), paddingUsed: !isZero(raw.subarray(0, padding)), used: !isZero(raw.subarray(padding)), allocated: node.resident ? null : totalOf(extentsOf(space, node.runs).filter(extent => extent.offset !== null)),
    preview: readable(raw.subarray(Math.max(0, raw.findIndex((byte, i) => i >= padding && byte)))), rows: hexRows(raw.subarray(0, PREVIEW)), more: Math.max(0, raw.length - PREVIEW),
  }
}

const name = hit => `carved-${hit.offset.toString(16).padStart(8, '0')}.${hit.extension}`
/** Number of separate places that extents cover. A hit in free space that needs more than one is probably two different files. */
const piecesOf = extents => extents.filter(({ offset }, i) => !i || offset !== extents[i - 1].offset + extents[i - 1].length).length
function search(state, { ref, types, limit, align }) {
  const { bytes, notes } = source(state, ref), at = locator(state, ref), { hits, more } = carve(bytes, { types, limit, align }), extents = isWrapped(state, ref) ? [] : resolve(state.vfs, ref).entry?.extents ?? []
  return {
    ref: formatRef({ ...parseRef(ref), record: null }), size: bytes.length, more, notes,
    hits: hits.map(hit => ({ ...hit, name: name(hit), imageOffset: at(hit.offset), pieces: Math.max(1, piecesOf(part(extents, hit.offset, hit.length))) })),
  }
}

function extract(state, { ref, offset, length, type = 'data' }) {
  const { bytes } = source(state, ref)
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1 || offset + length > bytes.length) throw new FormatError(`The range ${offset} + ${length} is outside the ${bytes.length} bytes of ${ref}`)
  const hit = carve(bytes.subarray(offset, offset + length), { limit: 1 }).hits[0], extension = hit?.offset === 0 ? hit.extension : type === 'data' ? 'bin' : type
  return state.store.addDerived({ parent: formatRef({ ...parseRef(ref), record: null }), name: name({ offset, extension }), method: 'Carved by signature', data: bytes.slice(offset, offset + length) })
}

export const diskOps = { 'disk.layout': layout, 'disk.istat': istat, 'disk.slack': slack, 'disk.carve': search, 'disk.carveExtract': extract }

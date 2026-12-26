/**
 * Operations on disk images: check stored hashes, compare two media, and put a snapshot delta on its parent. They accept any
 * reference to an E01, VMDK or VHDX, and treat everything else (a raw image, a partition, a derived disk) as raw data.
 */
import { FormatError } from '../bytes.js'
import { digests, sha256Hex } from '../hash.js'
import { LIMITS } from '../limits.js'
import { formatRef, parseRef } from '../refs.js'
import { identify } from '../signatures.js'
import { openContainer, resolve } from '../vfs.js'
import { attempt, byteText, checkHashes, countText, elsewhere, joinRuns, rangeText } from './images-media.js'

const SECTOR = 512, WRAPPERS = new Set(['e01', 'vmdk', 'vhdx'])
const APPLIED = 'Snapshot delta applied to its parent'

/**
 * The decoded image behind a reference. The container cache keeps it, so a file is decoded once however often it is used.
 *
 * A raw copy cannot show that parts of it are missing or which disk state it is. `/$Image`, a derived artifact taken from it
 * and a merged disk therefore keep what is known about the file they come from: gaps, damage and content ID.
 */
export function imageAt(state, ref) {
  const target = resolve(state.vfs, ref), { evidence, steps } = parseRef(target.ref)
  if (target.dir) throw new FormatError(`${target.ref} is a directory, not a disk image`)
  if (target.entry?.image) return { ...target.entry.image, ref: target.ref, name: resolve(state.vfs, formatRef({ evidence, steps: steps.slice(0, -1) })).name }
  const bytes = target.bytes()
  if (WRAPPERS.has(target.type ?? identify(bytes, target.name).type)) {
    const image = openContainer(state.vfs, target.ref)?.extra.image
    if (image) return { ...image, ref: target.ref, name: target.name }
  }
  const raw = { ref: target.ref, name: target.name, format: 'raw', label: 'Raw data', media: bytes, complete: true, size: bytes.length, sectorSize: SECTOR, unit: null, runs: [{ offset: 0, length: bytes.length, source: 'stored', fileOffset: 0 }], damaged: [], stored: null, warnings: [], sections: [], id: null, parent: null }
  const record = !steps.length && state.store.isDerived(evidence) ? state.store.derived().find(item => item.id === evidence) : null
  const merged = Boolean(record?.method.startsWith(APPLIED)), copied = Boolean(record && parseRef(record.parent)?.steps.at(-1)?.startsWith('/$Image'))
  const source = merged || copied ? attempt(() => imageAt(state, record.parent), () => null) : null
  if (!source?.media) return raw
  // A forced merge joins disks that do not belong together, so its result has no content ID.
  if (merged) return record.method === APPLIED ? { ...raw, id: source.id } : raw
  return sha256Hex(source.media) === record.sha256 ? { ...raw, id: source.id, parent: source.parent, runs: source.runs, damaged: source.damaged, unit: source.unit, caveat: source.caveat } : raw
}
function decoded(state, ref) {
  const image = imageAt(state, ref)
  if (!image.media) throw new FormatError(`${image.ref} cannot be decoded. ${image.problem ?? ''}`.trim())
  return image
}
const total = runs => runs.reduce((sum, run) => sum + run.length, 0)
/** Ranges whose real content is not known: parent or unknown ranges, and damaged ones that could not be unpacked. */
const gapsOf = images => joinRuns(images.flatMap(image => [...elsewhere(image), ...image.damaged.filter(item => !item.kept)]).map(({ offset, length }) => ({ offset, length, source: 'gap' })).sort((a, b) => a.offset - b.offset))

/** Hashes the decoded medium again and lists every damaged chunk, grain or block with its place in the file and on the medium. */
export function verifyImage(state, { ref, limit = 200 }) {
  const image = decoded(state, ref), { media, stored, complete, damaged, unit, sectorSize, format } = image, { md5, sha1, sha256 } = digests(media), { results, match } = checkHashes(stored, { md5, sha1 }, complete)
  const missing = total(elsewhere(image)), notes = []
  if (!results.length) notes.push(`${format === 'raw' ? 'A raw image stores no hash' : `This ${format.toUpperCase()} file stores no media hash`}, so it cannot prove its own integrity. Compare these values with the acquisition record`)
  if (missing) notes.push(`${byteText(missing)} are not in this file and were hashed as zeros, so these values do not describe the whole disk`)
  if (!complete) notes.push(`Only ${byteText(media.length)} of ${byteText(image.size)} are in this file, so the stored hash cannot be checked`)
  if (match === true && damaged.length) notes.push('The media hash matches although a chunk fails its checksum: the content is intact, only the stored checksum is damaged')
  return {
    ref: image.ref, format, label: image.label, size: media.length, declaredSize: image.size, sectorSize, sectors: Math.ceil(media.length / sectorSize), complete, calculated: { md5, sha1, sha256 }, results, match,
    chunks: format === 'raw' ? null : { name: unit.name, size: unit.size, total: unit.count, damagedCount: damaged.length, damaged: damaged.slice(0, limit), more: damaged.length > limit }, readErrors: (image.errors ?? []).slice(0, limit), sections: image.sections.slice(0, limit), notes, warnings: image.warnings,
  }
}

/** Where every range of the medium comes from: `stored`, `zero`, `parent`, `damaged` or `unknown`. */
export function mapImage(state, { ref, offset = 0, limit = 500, source = null }) {
  const image = decoded(state, ref), { sectorSize } = image, totals = {}
  for (const run of joinRuns(image.runs)) { totals[run.source] ??= { bytes: 0, ranges: 0 }; totals[run.source].bytes += run.length; totals[run.source].ranges++ }
  const runs = image.runs.filter(run => !source || run.source === source), from = Math.max(0, offset), rows = runs.slice(from, from + Math.min(limit, LIMITS.rows))
  return { ref: image.ref, format: image.format, size: image.size, sectorSize, unit: image.unit, id: image.id, parent: image.parent, totals, runs: rows.map(run => ({ ...run, sector: run.offset / sectorSize, sectors: Math.ceil(run.length / sectorSize) })), total: runs.length, more: runs.length > from + rows.length }
}

const holdsData = (media, from, to) => { for (let i = from; i < to; i++) if (media[i]) return true; return false }
/**
 * Compares two media of the same size sector by sector. A range counts as `written` when it was empty before, `cleared` when it
 * is empty after, and `changed` otherwise. Ranges that one of the files does not hold are left out and counted.
 */
export function compareImages(state, { refs = [], sectorSize = SECTOR, limit = 500 }) {
  if (refs.length !== 2) throw new FormatError('A comparison needs two references')
  if (![512, 4096].includes(sectorSize)) throw new FormatError('The sector size is 512 or 4096 bytes')
  const images = refs.map(ref => decoded(state, ref)), [before, after] = images.map(image => image.media), size = before.length
  if (size !== after.length) throw new FormatError(`The two media have different sizes (${byteText(size)} and ${byteText(after.length)}), so their sectors do not correspond`)
  const gaps = gapsOf(images), ranges = [], shown = Math.min(limit, LIMITS.rows)
  let open = null, count = 0, changedBytes = 0, changedSectors = 0, unknownBytes = 0, gap = 0
  const close = () => {
    if (open && ++count <= shown) { const { offset, length } = open, end = offset + length; ranges.push({ offset, length, sector: offset / sectorSize, sectors: Math.ceil(length / sectorSize), changedBytes: open.changed, change: !holdsData(before, offset, end) ? 'written' : !holdsData(after, offset, end) ? 'cleared' : 'changed' }) }
    open = null
  }
  for (let at = 0; at < size; at += sectorSize) {
    const end = Math.min(at + sectorSize, size)
    while (gap < gaps.length && gaps[gap].offset + gaps[gap].length <= at) gap++
    if (gap < gaps.length && gaps[gap].offset < end) { close(); unknownBytes += end - at; continue }
    let changed = 0
    for (let i = at; i < end; i++) if (before[i] !== after[i]) changed++
    if (!changed) { close(); continue }
    changedBytes += changed; changedSectors++
    open ??= { offset: at, length: 0, changed: 0 }
    open.length += end - at; open.changed += changed
  }
  close()
  const notes = []
  if (unknownBytes) notes.push(`${byteText(unknownBytes)} were not compared: one of the files does not hold them, or they are damaged${images.some(image => image.parent) ? '. Overlay a snapshot delta on its parent first to compare the whole disk' : ''}`)
  if (count > ranges.length) notes.push(`Only the first ${ranges.length} of ${count} changed ranges are listed`)
  return { refs: images.map(image => image.ref), size, sectorSize, sectors: Math.ceil(size / sectorSize), identical: !changedBytes && !unknownBytes, changedBytes, changedSectors, ranges, total: count, more: count > ranges.length, unknownBytes, notes }
}

/**
 * Applies a snapshot delta to its parent and keeps the merged raw disk as a derived artifact. The delta names the content ID its
 * parent had when the snapshot was taken. Another ID means another disk, or a parent that changed later: the merged result
 * would look fine and be wrong. That is refused, unless `force` is set, and then the method and the warnings say so.
 */
export function overlayDelta(state, { refs = [], force = false }) {
  if (refs.length !== 2) throw new FormatError('An overlay needs two references: the snapshot delta and its parent')
  const [delta, parent] = refs.map(ref => decoded(state, ref)), warnings = [], open = elsewhere(parent)
  if (!delta.parent) throw new FormatError(`${delta.ref} is not a snapshot delta: it names no parent disk`)
  if (open.length) throw new FormatError(`${parent.ref} does not hold a whole disk either: ${byteText(total(open))} are missing. If it is a snapshot delta, overlay it on its own parent first and use that result here`)
  if (delta.size !== parent.media.length) throw new FormatError(`The delta describes a disk of ${byteText(delta.size)}, but ${parent.ref} holds ${byteText(parent.media.length)}`)

  const expected = delta.parent.id, found = parent.id, link = !expected || !found ? 'unknown' : expected === found ? 'match' : 'mismatch'
  const difference = `The delta was made for a parent with the ID ${expected}, but ${parent.ref} has ${found}. It is another disk, or it was changed after the snapshot`
  if (link === 'mismatch' && !force) throw new FormatError(`${difference}. A merged disk could be wrong, so nothing was written`)
  if (link === 'mismatch') warnings.push(`${difference}. The merge was forced: the result may be a disk state that never existed`)
  if (link === 'unknown') warnings.push(`${expected ? `${parent.ref} carries no content ID` : 'The delta names no parent ID'}, so nothing proves that these two belong together`)
  if (parent.damaged.length) warnings.push(`The parent has ${countText(parent.damaged.length, `damaged ${parent.unit.name}`)}, which the merged disk inherits`)

  const media = parent.media.slice(), sources = { delta: 0, zero: 0, parent: 0 }
  for (const { offset, length, source } of delta.runs) {
    if (source === 'zero') media.fill(0, offset, offset + length)
    else if (source === 'stored' || source === 'damaged') media.set(delta.media.subarray(offset, offset + length), offset)
    sources[source === 'zero' ? 'zero' : source === 'stored' || source === 'damaged' ? 'delta' : 'parent'] += length
  }
  const unknown = joinRuns(delta.runs.filter(run => run.source === 'unknown'))
  if (delta.damaged.length) warnings.push(`The delta has ${countText(delta.damaged.length, `damaged ${delta.unit.name}`)} (${rangeText(delta.damaged, delta.sectorSize)}). Those ranges are incomplete in the merged disk`)
  if (unknown.length) warnings.push(`Nothing is known about ${rangeText(unknown, delta.sectorSize)} of the delta. The content of the parent was used there`)
  if (delta.caveat) warnings.push(`This delta is not in a clean state: ${delta.caveat}`)
  const record = state.store.addDerived({ parent: delta.ref, name: `${delta.name.replace(/\.[^.]+$/, '')}-merged.raw`, method: link === 'mismatch' ? `${APPLIED}; content IDs do not match` : APPLIED, data: media })
  return { ...record, refs: [delta.ref, parent.ref], link, expected, found, sources, warnings }
}

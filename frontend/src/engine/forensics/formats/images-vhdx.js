/**
 * Hyper-V virtual disks (VHDX, [MS-VHDX]): fixed, dynamic and differencing. Two copies of the header and of the region table
 * sit in the first megabyte. The region table leads to the metadata (disk size, block size, parent) and to the block
 * allocation table (BAT), which says for every block whether and where it is stored.
 *
 * Not supported: writing back a log that is still in use (reported as a warning) and the older VHD format.
 */
import { FormatError, cstring16, guid, isAscii, n64, need, text16, u16, u32, u64 } from '../bytes.js'
import { crc32c } from '../checksum.js'
import { LIMITS } from '../limits.js'
import { addRun, byteText, countText, joinRuns, rangeText } from './images-media.js'

const KIB64 = 0x10000, MIB = 1 << 20, NO_GUID = '00000000-0000-0000-0000-000000000000', FOUR_ZEROS = new Uint8Array(4)
const REGIONS = { '2dc27766-f623-4200-9d64-115e9bfd4a08': 'bat', '8b7ca206-4790-4b9a-b8fe-575f050f886e': 'metadata' }
const ITEMS = { 'caa16737-fa36-4d43-b3b6-33f0aa44e76b': 'parameters', '2fa54224-cd1b-4876-b211-5dbed83bf4b8': 'size', 'beca12ab-b2e6-4523-93ef-c309e000c746': 'diskId', '8141bf1d-a96f-4709-ba47-f233a8faab5f': 'sectorSize', 'cda348c7-445d-4471-9cc9-e9885251c556': 'physicalSize', 'a8d35f2d-b30b-454d-abf7-d3d84834ab0c': 'locator' }
const ABSENT = 0, UNDEFINED = 1, ZERO = 2, UNMAPPED = 3, FULL = 6, PARTIAL = 7

/** The CRC-32C of a structure, with its own checksum field at offset 4 counted as zero. */
const summed = (b, at, length) => at + length <= b.length && crc32c(b.subarray(at + 8, at + length), crc32c(FOUR_ZEROS, crc32c(b.subarray(at, at + 4)))) === u32(b, at + 4)

/** The header in use is the intact one with the higher sequence number; the other one holds the state before the last update. */
function readHeaders(b, warnings) {
  const headers = [1, 2].flatMap(place => {
    const at = place * KIB64
    if (!isAscii(b, at, 'head') || at + 4096 > b.length) { warnings.push(`Header ${place} is missing`); return [] }
    const ok = summed(b, at, 4096)
    if (!ok) warnings.push(`Header ${place} fails its checksum`)
    return [{ place, ok, sequence: u64(b, at + 8), fileWrite: guid(b, at + 16), dataWrite: guid(b, at + 32), logId: guid(b, at + 48), version: u16(b, at + 66), logLength: u32(b, at + 68), logAt: u64(b, at + 72) }]
  }).sort((a, z) => Number(z.ok) - Number(a.ok) || (z.sequence > a.sequence ? 1 : -1))
  if (headers.length && !headers[0].ok) warnings.push('No header is intact, so the state of the write log is uncertain')
  if (headers.length === 2 && headers.every(header => header.ok) && headers[0].sequence === headers[1].sequence) warnings.push('Both headers carry the same sequence number, so it is unclear which one is newer')
  return headers
}

function readRegions(b, warnings) {
  const copies = [3, 4].filter(place => isAscii(b, place * KIB64, 'regi')), good = copies.find(place => summed(b, place * KIB64, KIB64)), at = (good ?? copies[0]) * KIB64
  if (!copies.length) throw new FormatError('Both region tables of this VHDX are missing, so its metadata and blocks cannot be located')
  if (good !== 3) warnings.push(good ? 'The first region table is damaged; the second one was used' : 'No region table passes its checksum, so the positions read from it may be wrong')
  else if (!copies.includes(4) || !summed(b, 4 * KIB64, KIB64)) warnings.push('The second region table is damaged; the first one was used')
  const regions = {}, unknown = []
  for (let i = 0, count = u32(b, at + 8); i < Math.min(count, 2047); i++) {
    const entry = at + 16 + i * 32, id = guid(b, entry), name = REGIONS[id]
    if (name) regions[name] = { at: n64(b, entry + 16, `${name} region offset`), length: u32(b, entry + 24) }
    else if (u32(b, entry + 28) & 1) unknown.push(id)
  }
  if (!regions.metadata || !regions.bat) throw new FormatError(`The region table of this VHDX lists no ${regions.metadata ? 'block allocation table' : 'metadata'}`)
  return { ...regions, unknown }
}

function readMetadata(b, region) {
  if (!isAscii(b, region.at, 'metadata')) throw new FormatError(`No metadata table at offset ${region.at} of this VHDX`)
  const items = {}, unknown = []
  for (let i = 0, count = Math.min(u16(b, region.at + 10), 2047); i < count; i++) {
    const entry = region.at + 32 + i * 32, id = guid(b, entry), at = region.at + u32(b, entry + 16), length = u32(b, entry + 20)
    if (!ITEMS[id]) { if (u32(b, entry + 24) & 4) unknown.push(id); continue }
    need(b, at, length, 'VHDX metadata item')
    items[ITEMS[id]] = { at, length }
  }
  for (const [name, length] of [['parameters', 8], ['size', 8], ['sectorSize', 4]]) if (!(items[name]?.length >= length)) throw new FormatError('The metadata of this VHDX lacks the disk size, sector size or block size')
  const flags = u32(b, items.parameters.at + 4)
  return {
    unknown, blockSize: u32(b, items.parameters.at), fixed: Boolean(flags & 1), hasParent: Boolean(flags & 2), size: n64(b, items.size.at, 'virtual disk size'), sectorSize: u32(b, items.sectorSize.at),
    physicalSize: items.physicalSize?.length >= 4 ? u32(b, items.physicalSize.at) : null, diskId: items.diskId?.length >= 16 ? guid(b, items.diskId.at) : null, locator: items.locator ? readLocator(b, items.locator) : {},
  }
}
/** Key and value pairs that lead to the parent of a differencing disk, such as `relative_path` and `parent_linkage`. */
function readLocator(b, { at, length }) {
  const pairs = {}, count = length >= 20 ? u16(b, at + 18) : 0
  const string = (offset, size) => { if (offset + size > length) throw new FormatError('A parent locator entry lies outside its item'); return text16(b.subarray(at + offset, at + offset + size)) }
  for (let i = 0; i < count && 20 + i * 12 + 12 <= length; i++) { const entry = at + 20 + i * 12; pairs[string(u32(b, entry), u16(b, entry + 8))] = string(u32(b, entry + 4), u16(b, entry + 10)) }
  return pairs
}

/** Log entries that belong to the current log. Older entries stay in the log area, but carry another log ID. */
function pendingEntries(b, header) {
  let count = 0
  for (let at = Number(header.logAt), end = Math.min(b.length, at + header.logLength); at + 64 <= end; at += 4096) if (isAscii(b, at, 'loge') && guid(b, at + 32) === header.logId) count++
  return count
}

/** Decodes a VHDX into the shared image shape. Blocks and sectors that only the parent holds become `parent` runs. */
export function readVhdx(b) {
  need(b, 0, 520, 'The VHDX file identifier')
  const warnings = [], headers = readHeaders(b, warnings), header = headers[0] ?? null, regions = readRegions(b, warnings), meta = readMetadata(b, regions.metadata)
  const { size, sectorSize, blockSize, hasParent, locator } = meta, name = locator.relative_path || locator.absolute_win32_path || locator.volume_path || null
  const parent = hasParent ? { id: locator.parent_linkage?.replace(/[{}]/g, '').toLowerCase() || null, name } : null

  let problem = null
  if (header && header.version !== 1) problem = `Version ${header.version} of the VHDX format is not supported, so nothing is decoded`
  else if (regions.unknown.length || meta.unknown.length) problem = `This VHDX requires a feature that this parser does not know (${[...regions.unknown, ...meta.unknown][0]}), so nothing is decoded`
  else if (blockSize < MIB || blockSize > 256 * MIB || blockSize & (blockSize - 1) || ![512, 4096].includes(sectorSize)) problem = `The metadata describes blocks of ${blockSize} bytes and sectors of ${sectorSize} bytes, which is not possible`
  else if (!size || size % sectorSize) problem = `The metadata gives a disk size of ${size} bytes, which is not a whole number of sectors`
  else if (size > LIMITS.inflatedBytes) problem = `The disk holds ${byteText(size)}; this workbench decodes at most ${byteText(LIMITS.inflatedBytes)}`
  if (problem) warnings.push(problem)

  const logInUse = Boolean(header) && header.logId !== NO_GUID, pending = logInUse ? pendingEntries(b, header) : 0
  if (logInUse) warnings.push(`The write log is not empty: the disk was in use or was not closed cleanly. ${countText(pending, 'log entry', 'log entries')} still had to be written back. This parser does not apply the log, so the newest changes may be missing`)
  if (hasParent && !parent.id) warnings.push('This is a differencing disk, but its parent locator holds no parent ID')

  const blocks = problem ? 0 : Math.ceil(size / blockSize), ratio = (2 ** 23 * sectorSize) / blockSize, media = problem ? null : new Uint8Array(size), runs = [], damaged = [], count = { full: 0, partial: 0, absent: 0, zero: 0, released: 0, unlisted: 0 }
  // A table entry holds the state in its lowest three bits and the position in megabytes from bit 20.
  const entryAt = index => { const at = regions.bat.at + index * 8; return at + 8 <= Math.min(b.length, regions.bat.at + regions.bat.length) ? { state: b[at] & 7, at: ((u32(b, at) >>> 20) + u32(b, at + 4) * 4096) * MIB } : null }
  for (let index = 0; index < blocks; index++) {
    const offset = index * blockSize, length = Math.min(blockSize, size - offset), chunk = Math.floor(index / ratio), entry = entryAt(index + chunk), state = entry?.state
    const bad = (problem, kept, storedBytes = 0) => { damaged.push({ index, offset, length, sector: offset / sectorSize, sectors: length / sectorSize, fileOffset: entry.at, storedBytes, compressed: false, problem, kept }); addRun(runs, offset, length, 'damaged', entry.at) }
    if (!entry) { count.unlisted++; addRun(runs, offset, length, 'unknown'); continue }
    if (state === ABSENT) { count.absent++; addRun(runs, offset, length, hasParent ? 'parent' : 'zero'); continue }
    if (state === ZERO) { count.zero++; addRun(runs, offset, length, 'zero'); continue }
    if (state === UNDEFINED || state === UNMAPPED) { count.released++; addRun(runs, offset, length, 'zero'); continue }
    if (state !== FULL && !(state === PARTIAL && hasParent)) { bad(`its table entry has the state ${state}, which is not valid here`, false); continue }
    const there = Math.max(0, Math.min(length, b.length - entry.at))
    if (entry.at < MIB || !there) { bad(entry.at < MIB ? 'its table entry points into the headers' : 'it lies beyond the end of the file', false); continue }
    if (state === FULL) {
      count.full++
      media.set(b.subarray(entry.at, entry.at + there), offset)
      if (there < length) bad(`only ${there} of ${length} bytes are in the file`, true, there)
      else addRun(runs, offset, length, 'stored', entry.at)
      continue
    }
    // A partly stored block: one bit per sector of the whole chunk, lowest bit first. A set bit means "in this file".
    const bitmap = entryAt((chunk + 1) * ratio + chunk), first = ((index % ratio) * blockSize) / sectorSize
    count.partial++
    if (bitmap?.state !== FULL || bitmap.at + Math.ceil((first + length / sectorSize) / 8) > b.length || there < length) { bad(there < length ? `only ${there} of ${length} bytes are in the file` : 'its sector bitmap is missing', false, there); continue }
    for (let sector = 0; sector < length / sectorSize; sector++) {
      const bit = first + sector, from = entry.at + sector * sectorSize, here = b[bitmap.at + (bit >> 3)] >> (bit & 7) & 1
      if (here) media.set(b.subarray(from, from + sectorSize), offset + sector * sectorSize)
      addRun(runs, offset + sector * sectorSize, sectorSize, here ? 'stored' : 'parent', here ? from : null)
    }
  }
  if (damaged.length) warnings.push(`${countText(damaged.length, 'block')} cannot be read completely (first: block ${damaged[0].index}, ${damaged[0].problem}). Missing bytes read as zero`)
  if (count.unlisted) warnings.push(`The block allocation table is cut short: nothing is known about ${countText(count.unlisted, 'block')}`)
  if (count.released) warnings.push(`${countText(count.released, 'block')} ${count.released === 1 ? 'was' : 'were'} released by the guest (unmapped). They read as zero here, but old data can still be in the file`)
  const away = joinRuns(runs.filter(run => run.source === 'parent')), missing = away.reduce((sum, run) => sum + run.length, 0)
  if (away.length) warnings.push(`This is a differencing disk (checkpoint). ${byteText(missing)} of ${byteText(size)} are only in the parent ${name ? `"${name}"` : 'disk'} and read as zero here (${rangeText(away, sectorSize)}). Overlay the disk on its parent to see all of it`)

  const other = headers[1]
  return {
    format: 'vhdx', label: `Hyper-V ${hasParent ? 'differencing' : meta.fixed ? 'fixed' : 'dynamic'} disk (VHDX)`, media, complete: Boolean(media), size, sectorSize, unit: { name: 'block', size: blockSize, count: blocks }, damaged, stored: null, runs, warnings, problem, id: header?.dataWrite ?? null, parent, caveat: logInUse ? 'the write log was not applied' : null,
    sections: [{ name: 'file identifier', offset: 0, size: KIB64 }, ...headers.map(item => ({ name: `header ${item.place}`, offset: item.place * KIB64, size: 4096, checksumOk: item.ok })), { name: 'metadata', offset: regions.metadata.at, size: regions.metadata.length }, { name: 'block allocation table', offset: regions.bat.at, size: regions.bat.length }],
    info: {
      'Disk type': hasParent ? 'differencing' : meta.fixed ? 'fixed' : 'dynamic', Creator: cstring16(b, 8, 512) || 'not stored', 'Media size': size, 'Sector size': sectorSize, 'Physical sector size': meta.physicalSize, 'Block size': blockSize,
      ...(media ? { 'Blocks in this file': count.full, ...(hasParent ? { 'Blocks partly in this file': count.partial, 'Blocks only in the parent': count.absent } : { 'Blocks never written': count.absent }), 'Blocks marked as zero': count.zero || null, 'Released blocks': count.released || null, 'Damaged blocks': damaged.length || null } : {}),
      'Virtual disk ID (page 83)': meta.diskId, 'Header in use': header ? `header ${header.place}, sequence number ${header.sequence}${header.ok ? '' : ' (damaged)'}` : 'none', 'Other header': other ? `header ${other.place}, sequence number ${other.sequence}${other.ok ? '' : ' (damaged)'}` : null,
      'File write ID': header?.fileWrite, 'Data write ID': header?.dataWrite, 'Write log': !header ? 'unknown' : logInUse ? `in use, ${countText(pending, 'entry', 'entries')} not applied` : 'empty',
      'Parent file': name, 'Parent data write ID': parent?.id, 'Parent ranges': away.length ? rangeText(away, sectorSize) : null,
    },
  }
}

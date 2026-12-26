/**
 * EWF-E01 evidence files: EnCase 1-7, LinEn, FTK Imager, ewfacquire and the older SMART layout (S01). An image is cut into
 * chunks (usually 32 KiB) that are compressed with zlib or stored with an Adler-32; a table lists where each one starts.
 *
 * One segment file is read at a time. Not supported: a multi-segment set as a whole, logical evidence files (L01) and the
 * second version of the format (Ex01).
 */
import { FormatError, cstring, guid, hex, isZero, latin1, n64, need, text, text16, u16, u32 } from '../bytes.js'
import { adler32 } from '../checksum.js'
import { inflateZlib } from '../inflate.js'
import { LIMITS } from '../limits.js'
import { fromIso, fromUnix } from '../time.js'
import { attempt, byteText, countText, hashInfo } from './images-media.js'

const DESCRIPTOR = 76, MAX_SECTIONS = 4096
const FIELDS = { c: 'Case number', n: 'Evidence number', a: 'Description', e: 'Examiner', t: 'Notes', md: 'Device model', sn: 'Device serial number', l: 'Device label', av: 'Acquisition software', ov: 'Acquisition system', p: 'Password hash' }
const MEDIA = { 0: 'removable disk', 1: 'fixed disk', 3: 'optical disc', 14: 'single files', 16: 'memory' }
const LEVELS = { 0: 'none', 1: 'fast', 2: 'best' }
const pad = (value, width = 2) => String(value).padStart(width, '0')
const summed = (b, start, end) => end + 4 <= b.length && adler32(b.subarray(start, end)) === u32(b, end)

/** The chain of sections. Each descriptor names the next one and carries its own checksum. */
function readSections(b, warnings) {
  const sections = []
  for (let at = 13; sections.length < MAX_SECTIONS;) {
    if (at + DESCRIPTOR > b.length) { warnings.push(`The file is cut short: it ends at offset ${b.length}, inside or before the section that starts at ${at}`); break }
    const type = cstring(b, at, 16, latin1), checksumOk = summed(b, at, at + 72)
    if (!/^[a-z][a-z0-9]*$/.test(type)) { warnings.push(`No section starts at offset ${at}; reading stopped there`); break }
    if (!checksumOk) warnings.push(`The ${type} section at offset ${at} has a damaged descriptor (wrong checksum)`)
    const last = type === 'done' || type === 'next', next = attempt(() => n64(b, at + 16), () => 0), size = attempt(() => n64(b, at + 24), () => 0)
    const end = last ? at + DESCRIPTOR : next > at ? next : at + size
    if (end < at + DESCRIPTOR) { warnings.push(`The ${type} section at offset ${at} has an impossible size; reading stopped there`); break }
    sections.push({ type, offset: at, size: end - at, start: at + DESCRIPTOR, end: Math.min(end, b.length), checksumOk })
    if (last) break
    if (end > b.length) { warnings.push(`The file is cut short inside its ${type} section: at least ${countText(end - b.length, 'byte')} missing`); break }
    at = end
  }
  return sections
}

/** Header fields as `{ code: value }`. `header2` is UTF-16; the older `header` has one byte per character. */
function headerFields(b, { type, start, end }) {
  const { data } = inflateZlib(b.subarray(start, end), { max: LIMITS.textBytes })
  const lines = (type === 'header2' ? text16(data) : latin1(data)).replace(/^\uFEFF/, '').split('\n').map(line => line.replace(/\r$/, '')), at = lines.indexOf('main')
  if (at < 0) throw new FormatError('it has no "main" table')
  const values = (lines[at + 2] ?? '').split('\t')
  return Object.fromEntries((lines[at + 1] ?? '').split('\t').map((name, i) => [name.trim(), (values[i] ?? '').trim()]).filter(([name, value]) => name && value))
}
/** Dates are Unix seconds (UTC) in newer headers and calendar text without a zone ("2026 3 2 10 41 0") in older ones. */
export function headerDate(value) {
  if (/^\d+$/.test(value ?? '')) return fromUnix(Number(value))
  const parts = /^(\d{4}) (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(value ?? '')?.slice(1)
  return parts ? fromIso(`${parts.slice(0, 3).map(part => pad(part)).join('-')}T${parts.slice(3).map(part => pad(part)).join(':')}`) : null
}
/** Case fields from the best header. The zone-less time of the old header stands beside the UTC value of `header2`. */
function describeHeader(headers) {
  const best = headers.find(item => item.type === 'header2') ?? headers[0], old = headers.find(item => item.type === 'header'), info = {}
  if (!best) return info
  for (const [code, label] of Object.entries(FIELDS)) if (best.fields[code] && !(code === 'p' && best.fields.p === '0')) info[label] = best.fields[code]
  const show = stamp => `${stamp.iso}${stamp.zone === 'local' ? ' (local time, zone not stored)' : ''}`
  const acquired = headerDate(best.fields.m), system = headerDate(best.fields.u), local = headerDate(old?.fields.m)
  if (acquired) info['Acquisition date'] = show(acquired)
  if (system) info['System date'] = show(system)
  if (local?.zone === 'local' && acquired?.zone === 'utc') {
    const minutes = (local.ms - acquired.ms) / 60000, size = Math.abs(minutes)
    info['Acquisition date in the old header'] = show(local)
    if (size % 15 === 0 && size <= 14 * 60) info['UTC offset of the acquisition computer'] = `${minutes < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)} (difference between the two headers)`
  }
  return info
}

function readVolume(b, section) {
  const at = section.start, smart = section.size - DESCRIPTOR < 1052, body = smart ? 90 : 1048
  need(b, at, body + 4, 'The E01 volume section')
  const volume = { mediaType: b[at], chunks: u32(b, at + 4), sectorsPerChunk: u32(b, at + 8), sectorSize: u32(b, at + 12), sectors: smart ? u32(b, at + 16) : n64(b, at + 16, 'sector count'), checksumOk: summed(b, at, at + body), smart }
  if (![512, 1024, 2048, 4096].includes(volume.sectorSize) || volume.sectorsPerChunk < 1 || volume.sectorsPerChunk > 32768) throw new FormatError(`The volume section describes chunks of ${volume.sectorsPerChunk} sectors of ${volume.sectorSize} bytes, which is not possible`)
  return smart ? volume : { ...volume, flags: b[at + 36], compression: b[at + 52], setId: isZero(b.subarray(at + 64, at + 80)) ? null : guid(b, at + 64) }
}

/** One offset table. In the SMART layout the chunks follow the list inside the table section, without a list checksum. */
function readTable(b, section, data) {
  const at = section.start, list = at + 24
  need(b, at, 24, 'the table header')
  const count = u32(b, at), base = n64(b, at + 8, 'base offset'), end = list + count * 4
  if (end > section.end) throw new FormatError(`it announces ${count} chunks but has room for ${Math.max(0, Math.floor((section.end - list) / 4))}`)
  const area = data ?? { start: end, end: section.end }, starts = Array.from({ length: count }, (_, i) => u32(b, list + i * 4))
  const chunks = starts.map((value, i) => {
    const offset = base + (value & 0x7fffffff), next = i + 1 < count ? base + (starts[i + 1] & 0x7fffffff) : area.end
    return { offset, end: Math.min(next > offset ? next : area.end, area.end), compressed: value > 0x7fffffff, inside: offset >= area.start && offset < area.end }
  })
  return { type: section.type, offset: section.offset, chunks, ok: summed(b, at, at + 20) && (!data || summed(b, list, end)) }
}

/**
 * Finds chunks without a table, as after a cut transfer: the table follows the data and is lost first. Chunks lie back to
 * back and each one proves itself: a zlib stream ends with a checksum of its content, a stored chunk is followed by one.
 */
function walkChunks(b, { start, end }, first, { size, declared }) {
  const chunks = []
  for (let at = start; at < end;) {
    const rest = b.subarray(at, end), want = Math.min(size, declared - (first + chunks.length) * size)
    if (want <= 0) break
    let used = attempt(() => { const packed = inflateZlib(rest, { max: Math.min(size, LIMITS.inflatedBytes) }); return packed.checksumOk && packed.data.length >= want ? packed.consumed : 0 }, () => 0)
    const compressed = used > 0
    if (!compressed && summed(rest, 0, want)) used = want + 4
    if (!used) break
    chunks.push({ offset: at, end: at + used, compressed, inside: true })
    at += used
  }
  return chunks
}

/** Chunk positions in image order. A damaged table is replaced by its copy, `table2`, and a missing one by a walk. */
function readChunks(b, sections, layout, warnings) {
  const groups = [], chunks = []
  for (const section of sections) {
    if (section.type === 'sectors') groups.push({ data: section, tables: [] })
    else if (section.type === 'table' && !groups.at(-1)?.data) groups.push({ data: null, tables: [section] })
    else if (section.type.startsWith('table')) groups.at(-1)?.tables.push(section)
  }
  for (const { data, tables } of groups) {
    const read = tables.flatMap(section => attempt(() => [readTable(b, section, data)], error => { warnings.push(`The ${section.type} section at offset ${section.offset} cannot be used: ${error.message}`); return [] }))
    const best = read.find(item => item.ok) ?? read[0]
    for (const item of read) if (!item.ok) warnings.push(`The ${item.type} section at offset ${item.offset} fails its checksum${best.ok ? `; ${best.type} was used instead` : ', so chunk positions may be wrong'}`)
    if (read.length > 1 && read.every(item => item.ok) && read[0].chunks.some((chunk, i) => chunk.offset !== read[1].chunks[i]?.offset)) warnings.push('table and table2 are both intact but list different chunk positions; table was used')
    if (best) { chunks.push(...best.chunks); continue }
    if (!data) continue
    const found = walkChunks(b, data, chunks.length, layout)
    chunks.push(...found)
    if (found.length) warnings.push(`The table for the chunks at offset ${data.start} is missing. ${countText(found.length, 'chunk')} of ${layout.count} were found by reading the data in order; each one passes its own checksum`)
    // Without a table nothing says how many chunks were skipped, so later ones cannot be placed on the medium.
    if (data !== groups.at(-1).data && found.at(-1)?.end !== data.end) { warnings.push('Chunks after that point cannot be placed on the medium and are left out'); break }
  }
  return chunks
}

/** Unpacks one chunk into `media`. Returns null, or what is wrong with it. Bytes behind a wrong checksum are kept: often only the checksum is damaged. */
function unpack(b, chunk, media, start, want, size) {
  if (chunk.offset >= b.length) return { problem: 'it lies beyond the end of the file', kept: false }
  if (!chunk.inside) return { problem: 'its table entry points outside the chunk data', kept: false }
  const part = b.subarray(chunk.offset, chunk.end), length = part.length - 4
  const { data, intact, problem } = chunk.compressed
    ? attempt(() => { const packed = inflateZlib(part, { max: Math.min(size, LIMITS.inflatedBytes) }); return { data: packed.data, intact: packed.checksumOk } }, error => ({ problem: `it cannot be decompressed (${error.message})` }))
    : length < want ? { data: part, problem: `only ${part.length} of ${want + 4} bytes are stored` } : { data: part.subarray(0, length), intact: summed(part, 0, length) }
  if (data) media.set(data.subarray(0, want), start)
  if (problem) return { problem, kept: Boolean(data) }
  if (data.length < want) return { problem: `it holds only ${data.length} of ${want} bytes`, kept: true }
  return intact ? null : { problem: 'its checksum does not match its content', kept: true }
}

/** MD5 and SHA-1 that the imaging tool stored. An all-zero value means that none was set. */
function readHashes(b, sections, warnings) {
  const stored = { md5: null, sha1: null }
  const take = (key, value, type) => {
    if (!value || /^0*$/.test(value)) return
    if (stored[key] && stored[key] !== value) warnings.push(`The ${type} section stores another ${key === 'md5' ? 'MD5' : 'SHA-1'} (${value}) than an earlier section`)
    stored[key] ??= value
  }
  for (const { type, start, end } of sections) {
    if (type === 'digest' || type === 'hash') {
      const body = type === 'digest' ? 76 : 32
      if (end - start < body + 4) { warnings.push(`The ${type} section is cut short`); continue }
      if (!summed(b, start, start + body)) warnings.push(`The ${type} section fails its checksum, so the stored hash itself may be damaged`)
      take('md5', hex(b.subarray(start, start + 16)), type)
      if (type === 'digest') take('sha1', hex(b.subarray(start + 16, start + 36)), type)
    } else if (type === 'xhash') {
      const value = attempt(() => text(inflateZlib(b.subarray(start, end), { max: LIMITS.textBytes }).data), error => { warnings.push(`The xhash section cannot be read: ${error.message}`); return '' })
      take('md5', /<md5>([0-9a-f]{32})</i.exec(value)?.[1].toLowerCase(), type)
      take('sha1', /<sha1>([0-9a-f]{40})</i.exec(value)?.[1].toLowerCase(), type)
    }
  }
  return stored
}
/** Sector ranges the imaging tool could not read from the source device. */
function readErrors(b, sections, warnings) {
  return sections.filter(section => section.type === 'error2').flatMap(({ start, end }) => {
    if (start + 520 > end) { warnings.push('The error2 section is cut short'); return [] }
    const count = u32(b, start), room = Math.floor((end - start - 520) / 8)
    if (count > room) warnings.push(`The error2 section announces ${count} ranges but has room for ${room}`)
    return Array.from({ length: Math.min(count, room) }, (_, i) => ({ sector: u32(b, start + 520 + i * 8), sectors: u32(b, start + 524 + i * 8) }))
  })
}

/** Decodes one segment file into the shared image shape. `damaged` lists every bad chunk with its place in file and image. */
export function readEwf(b) {
  need(b, 0, 13, 'The E01 file header')
  const warnings = [], segment = u16(b, 9), sections = readSections(b, warnings), more = sections.at(-1)?.type === 'next'
  const unreadable = section => error => { warnings.push(`The ${section.type} section at offset ${section.offset} cannot be read: ${error.message}`); return [] }
  const headers = sections.filter(section => ['header', 'header2'].includes(section.type)).flatMap(section => attempt(() => [{ type: section.type, fields: headerFields(b, section) }], unreadable(section)))
  // EnCase repeats the volume data in a `data` section, which helps when the first copy is damaged.
  const volumes = sections.filter(section => ['volume', 'disk', 'data'].includes(section.type)).flatMap(section => attempt(() => [readVolume(b, section)], unreadable(section)))
  const volume = volumes.find(item => item.checksumOk) ?? volumes[0]
  if (!volume) throw new FormatError('This E01 file has no readable volume section, so the size and layout of the image are unknown')
  if (!volumes[0].checksumOk) warnings.push(`The volume section fails its checksum${volume.checksumOk ? '; its copy was used instead' : ', so the size and layout of the image may be wrong'}`)
  if (more) warnings.push(`This is segment ${segment} of a set. The image continues in the next segment file, which is not part of this item`)

  const { sectorSize } = volume, chunkSize = volume.sectorsPerChunk * sectorSize, declared = volume.sectors * sectorSize
  const chunks = readChunks(b, sections, { size: chunkSize, declared: Math.min(declared, LIMITS.inflatedBytes), count: volume.chunks }, warnings)
  if (sections.at(-1)?.type === 'done' && chunks.length !== volume.chunks) warnings.push(`The volume section announces ${countText(volume.chunks, 'chunk')}, but the tables list ${chunks.length}`)

  // Only chunks that are listed count. A missing tail stays missing: it is not filled with zeros up to the declared size.
  const size = Math.min(declared, chunks.length * chunkSize), complete = size === declared, damaged = [], runs = []
  const readable = segment === 1 && size > 0 && size <= LIMITS.inflatedBytes, media = readable ? new Uint8Array(size) : null
  for (let index = 0, offset = 0; readable && offset < size; index++, offset += chunkSize) {
    const chunk = chunks[index], length = Math.min(chunkSize, size - offset), problem = unpack(b, chunk, media, offset, length, chunkSize)
    if (problem) damaged.push({ index, offset, length, sector: offset / sectorSize, sectors: length / sectorSize, fileOffset: chunk.offset, storedBytes: chunk.end - chunk.offset, compressed: chunk.compressed, ...problem })
    runs.push({ offset, length, source: problem ? 'damaged' : 'stored', fileOffset: chunk.offset })
  }
  const problem = segment !== 1 ? `The image starts in segment 1 and this is segment ${segment}: the place of these chunks on the medium is unknown, so they are not decoded`
    : size > LIMITS.inflatedBytes ? `The image holds ${byteText(size)}; this workbench decodes at most ${byteText(LIMITS.inflatedBytes)}`
      : size ? null : 'No chunk of the image is in this file, so there is nothing to decode'
  if (problem) warnings.push(problem)
  else if (!complete) warnings.push(`Only the first ${byteText(size)} of ${byteText(declared)} are in this file, so the stored hash cannot be checked`)
  if (damaged.length) warnings.push(`${damaged.length} of ${countText(chunks.length, 'chunk')} ${damaged.length === 1 ? 'is' : 'are'} damaged: ${damaged.slice(0, 4).map(item => `chunk ${item.index} (sectors ${item.sector}-${item.sector + item.sectors - 1}): ${item.problem}`).join('; ')}${damaged.length > 4 ? '; and more' : ''}. ${damaged.some(item => !item.kept) ? 'A chunk that cannot be unpacked reads as zero' : 'The bytes are shown as stored'}`)

  const errors = readErrors(b, sections, warnings), stored = readHashes(b, sections, warnings), flags = volume.flags ?? 0
  if (errors.length) warnings.push(`The imaging tool could not read ${countText(errors.reduce((sum, item) => sum + item.sectors, 0), 'sector')} of the source, so the image does not hold their real content`)
  const image = {
    format: 'e01', label: `E01 evidence file${volume.smart ? ' (SMART layout)' : ''}`, media, complete, size: declared, sectorSize, unit: { name: 'chunk', size: chunkSize, count: volume.chunks }, damaged, stored, errors, runs, warnings, problem, id: null, parent: null,
    sections: sections.map(({ type, offset, size: length, checksumOk }) => ({ name: type, offset, size: length, checksumOk })),
    info: {
      ...describeHeader(headers), 'Media type': `${MEDIA[volume.mediaType] ?? `type ${volume.mediaType}`}${flags & 2 ? ', physical device' : ''}${flags & 12 ? ', write blocker used' : ''}`,
      'Media size': declared, 'Sector size': sectorSize, 'Chunk size': chunkSize, Chunks: volume.chunks, 'Compressed size': chunks.reduce((sum, chunk) => sum + Math.max(0, chunk.end - chunk.offset), 0), Compression: LEVELS[volume.compression],
      'Segment set ID': volume.setId, Segment: more ? `${segment}, more follow` : segment, 'Read errors at acquisition': errors.length ? `${errors.slice(0, 8).map(item => `sectors ${item.sector}-${item.sector + item.sectors - 1}`).join(', ')}${errors.length > 8 ? ` and ${errors.length - 8} more ranges` : ''}` : null,
      'Damaged chunks': media ? damaged.length : null, 'Stored MD5': stored.md5 ?? 'none', 'Stored SHA-1': stored.sha1 ?? 'none',
    },
  }
  Object.assign(image.info, hashInfo(image))
  return image
}

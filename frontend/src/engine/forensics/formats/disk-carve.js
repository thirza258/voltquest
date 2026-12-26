/**
 * File carving: finds files by their first bytes and follows the format to its end. It needs no file system, so it works in free
 * space, slack, memory and damaged volumes, and it returns neither a name nor times.
 *
 * - `endFound` is true when the format's own end was reached. `valid` is true when a checksum of the format was verified (PNG,
 *   ZIP, gzip), null when the structure is complete but the format has no checksum, and false when something does not fit.
 * - Only files stored in one piece come out whole. A fragmented file continues with foreign data after its first fragment.
 * - After a complete hit the search goes on behind it, so pictures inside a document are not listed separately.
 */
import { FormatError, be16, be32, encode, indexOf, isAscii, latin1, slice, u16, u32, u8 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { gunzip } from '../inflate.js'
import { readZip } from '../zip.js'
import { count } from './disk-volume.js'

const WINDOW = 32 << 20, INFLATED = 16 << 20, CHECKED = 64 << 20, QUIET = 4 << 20
const LATER = 'Not checked: this search has reached its limit for unpacking and checking content. Search a smaller part to check this file.'
const END = { jpeg: Uint8Array.of(0xff, 0xd9), pdf: encode('%%EOF'), zip: Uint8Array.of(0x50, 0x4b, 5, 6) }, NEXT_PDF = encode('%PDF-')

/**
 * What all parsers of one search share. Many broken starts in a large image must not cost a full pass each: `find` remembers the
 * positions of every mark, and `spend` limits how many bytes are unpacked or summed up to check files.
 */
function shared(bytes, checked) {
  const marks = new Map()
  let left = checked
  return {
    /** Next position of a mark. File starts come in rising order, so what lies between the known positions and `from` is not needed later. */
    find(mark, from) {
      if (!marks.has(mark)) marks.set(mark, { found: [], end: 0 })
      const known = marks.get(mark), { found } = known
      let low = 0
      for (let high = found.length; low < high;) { const middle = (low + high) >> 1; if (found[middle] < from) low = middle + 1; else high = middle }
      if (low < found.length) return found[low]
      const at = known.end < bytes.length ? indexOf(bytes, mark, Math.max(from, known.end)) : -1
      if (at < 0) known.end = bytes.length; else { found.push(at); known.end = at + 1 }
      return at
    },
    room: () => Math.max(0, left),
    spend: amount => (left -= amount) >= 0,
  }
}

/** Runs a structure parser. When it stops at damage or at the end of the data, the part that did follow the format is the hit. */
function follow(b, parse) {
  const state = { at: 0, detail: '' }
  try { return { detail: state.detail, ...parse(state) } } catch (error) {
    if (!(error instanceof FormatError)) throw error
    return { length: Math.min(state.at, b.length), endFound: false, valid: false, check: `The structure ends at byte ${Math.min(state.at, b.length)}: ${state.at >= b.length ? 'the data is cut off' : error.message}`, detail: state.detail }
  }
}
const stop = message => { throw new FormatError(message) }

/** Behind a scan header comes compressed data. In it, 0xFF is followed by 0x00 or by a restart marker, and it is never far away. */
function nextMarker(b, from) {
  for (let at = from, quiet = from; at + 1 < b.length; at++) {
    if (b[at] !== 0xff) { if (at - quiet > QUIET) stop('what follows is no image data'); continue }
    if (b[at + 1] !== 0 && (b[at + 1] < 0xd0 || b[at + 1] > 0xd7)) return at
    quiet = at
  }
  return b.length
}
function jpeg(b, { find }) {
  if (!(b[3] >= 0xc0) || b[3] === 0xff || (b[3] >= 0xd0 && b[3] <= 0xda)) return null
  const found = follow(b, state => {
    let scans = 0
    state.at = 2
    for (;;) {
      if (u8(b, state.at) !== 0xff) stop('a segment marker is missing')
      while (u8(b, state.at + 1) === 0xff) state.at++
      const marker = b[state.at + 1], length = marker === 0xd9 ? 0 : be16(b, state.at + 2)
      if (marker === 0xd9) return { length: state.at + 2, endFound: true, valid: scans ? null : false, check: scans ? 'All segments up to the end marker follow each other. JPEG has no checksum.' : 'The end marker comes before any image data', detail: state.detail }
      if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8) || length < 2) stop('an invalid segment marker')
      if (marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) state.detail = `${be16(b, state.at + 7)} x ${be16(b, state.at + 5)} pixels`
      state.at += 2 + length
      if (marker === 0xda) { scans++; state.at = nextMarker(b, state.at) }
    }
  })
  if (found.endFound) return found
  const footer = find(END.jpeg, 4)
  return footer < 0 || footer > WINDOW ? found : { ...found, length: footer + 2, endFound: true, check: `${found.check}. The end shown here is the next FF D9.` }
}

function png(b, { spend }) {
  if (!isAscii(b, 4, '\r\n\u001a\n')) return null
  return follow(b, state => {
    let bad = null, chunks = 0, skipped = false
    state.at = 8
    for (;;) {
      const length = be32(b, state.at), type = latin1(slice(b, state.at + 4, 4))
      if (!/^[A-Za-z]{4}$/.test(type) || (!chunks && type !== 'IHDR')) stop('a chunk has an invalid type')
      const body = slice(b, state.at + 4, length + 4, `chunk ${type}`), stored = be32(b, state.at + 8 + length)
      chunks++
      if (type === 'IHDR') state.detail = `${be32(b, 16)} x ${be32(b, 20)} pixels`
      if (!spend(length)) skipped = true; else if (crc32(body) !== stored) bad ??= `The CRC-32 of chunk ${chunks} (${type}) does not match`
      state.at += 12 + length
      if (type === 'IEND') return { length: state.at, endFound: true, valid: bad ? false : skipped ? null : true, check: bad ?? (skipped ? LATER : `The CRC-32 of all ${chunks} chunks matches`), detail: state.detail }
    }
  })
}

function gif(b) {
  if (!isAscii(b, 3, '87a') && !isAscii(b, 3, '89a')) return null
  return follow(b, state => {
    const colours = flags => flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0, blocks = () => { while (u8(b, state.at)) state.at += b[state.at] + 1; state.at++ }
    let images = 0
    state.detail = `${u16(b, 6)} x ${u16(b, 8)} pixels`
    state.at = 13 + colours(b[10])
    for (;;) {
      const kind = u8(b, state.at)
      if (kind === 0x3b) return { length: state.at + 1, endFound: true, valid: images ? null : false, check: `${count(images, 'image')} up to the end marker. GIF has no checksum.`, detail: state.detail }
      if (kind === 0x21) { state.at += 2; blocks() }
      else if (kind === 0x2c) { images++; state.at += 11 + colours(u8(b, state.at + 9)); blocks() }
      else stop('an unknown block')
    }
  })
}

function pdf(b, { find }) {
  const head = latin1(b.subarray(0, 8)), detail = `version ${head.slice(5)}`
  if (!/^%PDF-\d\.\d$/.test(head)) return null
  const next = find(NEXT_PDF, 5), limit = Math.min(next < 0 ? b.length : next, WINDOW)
  let sound = null, any = null
  // Every saved revision ends in %%EOF. The line before it holds the position of the cross-reference table, counted from the header.
  for (let at = find(END.pdf, 8); at >= 0 && at + 5 <= limit; at = find(END.pdf, at + 5)) {
    const xref = Number(/startxref\s+(\d{1,10})\s*$/.exec(latin1(b.subarray(Math.max(0, at - 64), at)))?.[1] ?? NaN), end = at + 5 + (b[at + 5] === 13 ? 1 + (b[at + 6] === 10) : Number(b[at + 5] === 10))
    if (xref < at && (isAscii(b, xref, 'xref') || /^\d+ \d+ obj/.test(latin1(b.subarray(xref, xref + 24))))) sound = end; else any ??= end
  }
  if (sound) return { length: sound, endFound: true, valid: null, check: 'The last revision points to its cross-reference table. PDF has no checksum.', detail }
  if (any) return { length: any, endFound: true, valid: false, check: 'The end marker does not lead to a cross-reference table, so parts are missing or foreign', detail }
  return { length: limit, endFound: false, valid: false, check: 'No end marker (%%EOF) before the next PDF or the end of the data', detail }
}

function zip(b, tools) {
  if (b.length < 30 || u16(b, 4) > 63 || !u16(b, 26)) return null
  let walked = 0, files = 0
  // Members whose size is stored in front of them can be skipped; streamed ones have it behind them.
  while (isAscii(b, walked, 'PK\u0003\u0004') && walked + 30 <= b.length) { files++; const size = u32(b, walked + 18), next = walked + 30 + u16(b, walked + 26) + u16(b, walked + 28) + size; if (u16(b, walked + 6) & 8 && !size) { walked = next; break } walked = next }
  // An end record says where its archive began. A record that leads to a later start belongs to an archive inside or behind this one.
  for (let at = tools.find(END.zip, 30), tries = 0; at >= 0 && at + 22 <= Math.min(b.length, WINDOW) && tries < 100; at = tools.find(END.zip, at + 4), tries++) {
    const start = at - u32(b, at + 12) - u32(b, at + 16), length = Math.min(at + 22 + u16(b, at + 20), b.length)
    if (start < 0) return { length, endFound: true, valid: false, check: `The directory at the end belongs to an archive that began ${-start} bytes earlier. Its first part is lost.`, detail: count(u16(b, at + 10), 'member') }
    if (start === 0) return { ...members(b.subarray(0, length), tools), length, endFound: true }
  }
  return { length: Math.min(walked, b.length), endFound: false, valid: false, check: 'No central directory follows', detail: `at least ${count(files, 'member')}` }
}
/** Verifies the members against the CRC-32 values in the directory, and names the kind of document. */
function members(b, { spend }) {
  let archive
  try { archive = readZip(b) } catch (error) { if (error instanceof FormatError) return { valid: false, check: error.message, detail: '' }; throw error }
  const names = archive.entries.map(entry => entry.path), kind = [['docx', '/word/document.xml'], ['xlsx', '/xl/workbook.xml'], ['pptx', '/ppt/presentation.xml'], ['apk', '/AndroidManifest.xml'], ['jar', '/META-INF/MANIFEST.MF']].find(([, name]) => names.includes(name))?.[0]
  let checked = 0, locked = 0, bad = null
  for (const entry of archive.entries) {
    if (entry.dir) continue
    if (entry.encrypted) { locked++; continue }
    if (entry.size > INFLATED || !spend(entry.size)) continue
    try { entry.read(); checked++ } catch (error) { if (!(error instanceof FormatError)) throw error; bad ??= error.message }
  }
  const files = archive.entries.filter(entry => !entry.dir).length
  return { valid: bad ? false : checked === files ? true : null, check: bad ?? `The CRC-32 of ${checked} of ${count(files, 'member')} matches${locked ? `; ${locked} encrypted` : ''}`, detail: count(archive.entries.length, 'member'), ...(kind ? { extension: kind } : {}) }
}

function gzip(b, { room, spend }) {
  if (b.length < 18 || b[3] & 0xe0 || ![0, 2, 4].includes(b[8]) || (b[9] > 13 && b[9] !== 255)) return null
  if (!room()) return { length: Math.min(b.length, 4096), endFound: false, valid: null, check: `${LATER} The first 4096 bytes are given.`, detail: '' }
  try {
    const { data, name, checksumOk, consumed } = gunzip(b.subarray(0, WINDOW / 4), { max: Math.min(INFLATED, room()) })
    spend(data.length)
    if (checksumOk === null) return { length: Math.min(consumed, b.length), endFound: false, valid: false, check: 'The data ends before the checksum', detail: name ?? '' }
    return { length: consumed, endFound: true, valid: checksumOk, check: checksumOk ? 'The CRC-32 of the unpacked data matches' : 'The CRC-32 of the unpacked data does not match', detail: `${name ? `${name}, ` : ''}${data.length} bytes unpacked` }
  } catch (error) {
    if (!(error instanceof FormatError)) throw error
    spend(1 << 20)            // how much was unpacked before the error is not known
    return { length: Math.min(b.length, 4096), endFound: false, valid: false, check: `${error.message}. Length unknown: the first 4096 bytes are given.`, detail: '' }
  }
}

function sqlite(b) {
  if (b.length < 100 || !isAscii(b, 0, 'SQLite format 3\0')) return null
  const page = be16(b, 16) === 1 ? 65536 : be16(b, 16), pages = be32(b, 28), length = page * pages, detail = `${count(pages, 'page')} of ${page} bytes`
  if (page < 512 || page & (page - 1) || b[21] !== 64) return null
  // Programs before SQLite 3.7 leave the page count wrong. It counts only while these two change counters agree.
  if (!pages || be32(b, 24) !== be32(b, 92)) return { length: page, endFound: false, valid: false, check: 'The header does not hold a reliable page count, so only the first page is given', detail }
  if (length > b.length) return { length: b.length, endFound: false, valid: false, check: `The header declares ${length} bytes; ${b.length} follow`, detail }
  const strange = Array.from({ length: pages }, (_, i) => i * page).find(at => at && ![0, 2, 5, 10, 13].includes(b[at]) && b[at] > 5)
  return { length, endFound: true, valid: b[100] === 13 || b[100] === 5 ? strange === undefined ? null : false : false, check: strange === undefined ? 'The length comes from the page count in the header. SQLite has no checksum.' : `The page at byte ${strange} does not look like a database page`, detail }
}

export const CARVERS = {
  jpeg: { label: 'JPEG image', extension: 'jpg', first: [0xff, 0xd8, 0xff], carve: jpeg }, png: { label: 'PNG image', extension: 'png', first: [0x89, 0x50, 0x4e, 0x47], carve: png }, gif: { label: 'GIF image', extension: 'gif', first: [0x47, 0x49, 0x46, 0x38], carve: gif },
  pdf: { label: 'PDF document', extension: 'pdf', first: [0x25, 0x50, 0x44, 0x46], carve: pdf }, zip: { label: 'ZIP archive or Office document', extension: 'zip', first: [0x50, 0x4b, 3, 4], carve: zip }, gzip: { label: 'gzip data', extension: 'gz', first: [0x1f, 0x8b, 8], carve: gzip },
  sqlite: { label: 'SQLite database', extension: 'sqlite', first: [0x53, 0x51, 0x4c, 0x69], carve: sqlite },
}

/**
 * Hits in order of their offset. `align` limits the search to multiples of it; 512 is faster and skips embedded files. `checked`
 * is the number of content bytes that one search unpacks or sums up at most.
 */
export function carve(bytes, { types = Object.keys(CARVERS), limit = 200, align = 1, checked = CHECKED } = {}) {
  const unknown = types.filter(type => !Object.hasOwn(CARVERS, type))
  if (unknown.length) throw new FormatError(`Unknown file type for carving: ${unknown.join(', ')}`)
  const starts = Array.from({ length: 256 }, () => []), hits = [], tools = shared(bytes, checked), step = Math.max(1, Math.floor(align) || 1), most = Math.max(1, Math.min(Math.floor(limit) || 200, 1000))
  for (const type of types) starts[CARVERS[type].first[0]].push(type)
  for (let at = 0; at < bytes.length; at += step) {
    const type = starts[bytes[at]].find(name => CARVERS[name].first.every((value, i) => bytes[at + i] === value))
    if (!type) continue
    const start = at, find = (mark, from) => { const found = tools.find(mark, start + from); return found < 0 ? -1 : found - start }
    const { label, extension, carve: parse } = CARVERS[type], found = parse(bytes.subarray(at), { ...tools, find })
    if (!found) continue
    if (hits.length === most) return { hits, more: true }
    hits.push({ type, label, extension, offset: at, ...found })
    // A complete file is skipped as a whole, and so are the members of a ZIP archive whose directory is missing.
    if (found.endFound ? found.valid !== false || type === 'zip' : type === 'zip') at += Math.max(0, Math.ceil(found.length / step) - 1) * step
  }
  return { hits, more: false }
}

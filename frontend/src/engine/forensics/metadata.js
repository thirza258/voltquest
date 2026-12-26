/** Metadata stored inside files: Office properties, PDF information, EXIF, and PNG text. */
import { be16, be32, isAscii, latin1, slice, text, u16, u32, cstring } from './bytes.js'
import { childNamed, innerText, parseXml } from './xml.js'
import { readZip } from './zip.js'
import { fromIso } from './time.js'

function xmlEntry(zip, path) {
  const entry = zip.entries.find(item => item.path === path)
  return entry ? parseXml(text(entry.read()).replace(/^\uFEFF/, '')) : null
}
function officeMetadata(bytes) {
  const zip = readZip(bytes), core = xmlEntry(zip, '/docProps/core.xml'), app = xmlEntry(zip, '/docProps/app.xml'), out = []
  const add = (node, name, label, time = false) => { const child = node && childNamed(node, name); if (child && innerText(child)) out.push({ label, value: innerText(child), stamp: time ? fromIso(innerText(child)) : null, source: node === core ? 'docProps/core.xml' : 'docProps/app.xml' }) }
  add(core, 'title', 'Title'); add(core, 'creator', 'Author'); add(core, 'lastModifiedBy', 'Last saved by'); add(core, 'revision', 'Revision')
  add(core, 'created', 'Created', true); add(core, 'modified', 'Modified', true); add(core, 'lastPrinted', 'Last printed', true)
  add(app, 'Application', 'Application'); add(app, 'Company', 'Company'); add(app, 'TotalTime', 'Editing time (minutes)'); add(app, 'Pages', 'Pages'); add(app, 'Template', 'Template')
  return out
}
/** Paragraph text of a Word document, for preview and search. */
export function docxText(bytes) {
  const document = xmlEntry(readZip(bytes), '/word/document.xml')
  const paragraphs = []
  const walk = node => { if (node.name === 'w:p') paragraphs.push(collect(node)); else node.children.forEach(walk) }
  const collect = node => node.name === 'w:t' ? node.text : node.name === 'w:tab' ? '\t' : node.children.map(collect).join('')
  if (document) walk(document)
  return paragraphs.join('\n')
}

/** PDF dates "D:20260302140509+07'00'". */
export function pdfDate(value) {
  const match = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(Z|[+-]\d{2})?'?(\d{2})?/.exec(value)
  if (!match) return null
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', zone, minutes = '00'] = match
  return fromIso(`${y}-${mo}-${d}T${h}:${mi}:${s}${!zone ? '' : zone === 'Z' ? 'Z' : `${zone}:${minutes}`}`)
}
function pdfMetadata(bytes) {
  const source = latin1(bytes), out = [{ label: 'PDF version', value: source.slice(5, 8), stamp: null, source: 'header' }]
  // An incremental save appends a new trailer and new versions of objects: the last one counts.
  const info = [...source.matchAll(/\/Info (\d+) (\d+) R/g)].at(-1)
  const object = info ? [...source.matchAll(new RegExp(`(?:^|[\\r\\n])${info[1]} ${info[2]} obj([\\s\\S]*?)endobj`, 'g'))].at(-1)?.[1] : null
  if (object) for (const [, key, value] of object.matchAll(/\/(Title|Author|Subject|Creator|Producer|CreationDate|ModDate)\s*\(((?:\\.|[^\\)])*)\)/g)) out.push({ label: { CreationDate: 'Created', ModDate: 'Modified', Creator: 'Creating application' }[key] ?? key, value: value.replace(/\\([()\\])/g, '$1'), stamp: /Date$/.test(key) ? pdfDate(value) : null, source: 'Info dictionary' })
  const updates = [...source.matchAll(/%%EOF/g)].length
  if (updates > 1) out.push({ label: 'Saved revisions', value: String(updates), stamp: null, source: 'one %%EOF per incremental save' })
  return out
}

const EXIF_TAGS = { 0x010f: 'Camera make', 0x0110: 'Camera model', 0x0131: 'Software', 0x0132: 'File changed (camera local time)', 0x013b: 'Artist', 0x9003: 'Taken (camera local time)', 0x9004: 'Digitized (camera local time)', 0x9010: 'Time offset', 0x9011: 'Taken: UTC offset', 0xa002: 'Width', 0xa003: 'Height' }
const GPS_TAGS = { 1: 'latRef', 2: 'lat', 3: 'lonRef', 4: 'lon', 7: 'time', 0x1d: 'date' }
/** EXIF fields from a TIFF block. Camera times are local; GPS time is UTC. */
export function parseExif(tiff) {
  const little = isAscii(tiff, 0, 'II')
  const r16 = o => (little ? u16 : be16)(tiff, o), r32 = o => (little ? u32 : be32)(tiff, o)
  const out = [], gps = {}
  const value = at => {
    const type = r16(at + 2), count = r32(at + 4), size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] ?? 1
    const offset = size * count > 4 ? r32(at + 8) : at + 8
    if (type === 2) return cstring(tiff, offset, count)
    if (type === 3) return r16(offset)
    if (type === 4) return r32(offset)
    if (type === 5) return Array.from({ length: Math.min(count, 8) }, (_, i) => r32(offset + i * 8) / (r32(offset + i * 8 + 4) || 1))
    return latin1(slice(tiff, offset, Math.min(count, 64)))
  }
  const directory = (offset, tags, sink) => {
    const count = r16(offset)
    for (let i = 0; i < Math.min(count, 200); i++) {
      const at = offset + 2 + i * 12, tag = r16(at)
      if (tag === 0x8769) directory(r32(at + 8), EXIF_TAGS, sink)
      else if (tag === 0x8825) directory(r32(at + 8), GPS_TAGS, (name, v) => { gps[name] = v })
      else if (tags[tag]) sink(tags[tag], value(at))
    }
  }
  directory(r32(4), EXIF_TAGS, (label, v) => {
    const time = /time\)/.test(label) && /^(\d{4}):(\d{2}):(\d{2}) (.*)$/.exec(String(v))
    out.push({ label, value: String(v), stamp: time ? fromIso(`${time[1]}-${time[2]}-${time[3]} ${time[4]}`) : null, source: 'EXIF' })
  })
  if (gps.lat && gps.lon) {
    const degrees = ([d, m, s], ref) => (d + m / 60 + s / 3600) * (/[SW]/.test(ref) ? -1 : 1)
    out.push({ label: 'GPS position', value: `${degrees(gps.lat, gps.latRef).toFixed(5)}, ${degrees(gps.lon, gps.lonRef).toFixed(5)}`, stamp: null, source: 'EXIF GPS' })
    if (gps.date && gps.time) { const two = v => String(Math.floor(v)).padStart(2, '0'); const iso = `${gps.date.replaceAll(':', '-')}T${gps.time.map(two).join(':')}Z`; out.push({ label: 'GPS time (UTC)', value: iso, stamp: fromIso(iso), source: 'EXIF GPS' }) }
  }
  return out
}
function jpegMetadata(bytes) {
  for (let at = 2; at + 4 < bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda;) {
    const size = be16(bytes, at + 2)
    if (bytes[at + 1] === 0xe1 && isAscii(bytes, at + 4, 'Exif\0\0')) return parseExif(slice(bytes, at + 10, size - 8))
    at += 2 + size
  }
  return []
}
function pngMetadata(bytes) {
  const out = [{ label: 'Dimensions', value: `${be32(bytes, 16)} × ${be32(bytes, 20)}`, stamp: null, source: 'IHDR' }]
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = be32(bytes, at), kind = latin1(slice(bytes, at + 4, 4))
    if (kind === 'tEXt') { const [key, ...rest] = latin1(slice(bytes, at + 8, size)).split('\0'); out.push({ label: key, value: rest.join('\0'), stamp: fromIso(rest.join('')), source: 'tEXt' }) }
    if (kind === 'IEND') break
    at += 12 + size
  }
  return out
}

/** `[{ label, value, stamp, source }]` for supported types; an empty list means nothing was found. */
export function embeddedMetadata(bytes, type) {
  if (type === 'docx' || type === 'xlsx') return officeMetadata(bytes)
  if (type === 'pdf') return pdfMetadata(bytes)
  if (type === 'jpeg') return jpegMetadata(bytes)
  if (type === 'png') return pngMetadata(bytes)
  return []
}

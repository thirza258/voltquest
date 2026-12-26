/** tar (ustar, GNU long names, pax headers) and cpio "newc" readers. */
import { FormatError, cstring, isAscii, isZero, need, slice, text } from './bytes.js'
import { fromUnix } from './time.js'
import { LIMITS } from './limits.js'

export const isTar = b => b.length >= 512 && isAscii(b, 257, 'ustar')
export const isCpio = b => isAscii(b, 0, '070701') || isAscii(b, 0, '070702')
const TYPES = { 0: 'file', '\0': 'file', 7: 'file', 1: 'hard link', 2: 'symlink', 3: 'character device', 4: 'block device', 5: 'directory', 6: 'fifo' }

function octal(b, offset, length) {
  if (b[offset] & 0x80) { let value = 0; for (let i = offset + 1; i < offset + length; i++) value = value * 256 + b[i]; return value }
  const value = cstring(b, offset, length).trim()
  if (value && !/^[0-7]+$/.test(value)) throw new FormatError(`tar field at ${offset} is not octal`)
  return value ? parseInt(value, 8) : 0
}
function pax(data) {
  const out = {}
  for (let at = 0; at < data.length;) {
    let space = at
    while (space < data.length && data[space] !== 0x20) space++
    const length = Number(text(data.subarray(at, space)))
    if (!length) break
    const [key, ...value] = text(data.subarray(space + 1, at + length - 1)).split('=')
    out[key] = value.join('='); at += length
  }
  return out
}

export function readTar(b) {
  const entries = [], warnings = []
  let at = 0, longName = null, longLink = null, extended = {}
  while (at + 512 <= b.length) {
    const header = b.subarray(at, at + 512)
    if (isZero(header)) break
    if (entries.length >= LIMITS.entries) { warnings.push(`Only the first ${LIMITS.entries} entries were read`); break }
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : header[i]
    if (sum !== octal(header, 148, 8)) throw new FormatError(`tar header at offset ${at} fails its checksum`)
    const size = octal(header, 124, 12), type = String.fromCharCode(header[156]), offset = at + 512
    need(b, offset, size, 'tar member')
    const data = b.subarray(offset, offset + size)
    at = offset + Math.ceil(size / 512) * 512
    if (type === 'L') { longName = cstring(data, 0); continue }
    if (type === 'K') { longLink = cstring(data, 0); continue }
    if (type === 'x') { extended = pax(data); continue }
    if (type === 'g') continue
    const prefix = isAscii(header, 257, 'ustar\0') ? cstring(header, 345, 155) : ''
    const name = extended.path ?? longName ?? `${prefix ? `${prefix}/` : ''}${cstring(header, 0, 100)}`
    const mtime = extended.mtime ? Math.floor(Number(extended.mtime)) : octal(header, 136, 12)
    entries.push({
      path: `/${name.replace(/^(?:\.?\/)+/, '').replace(/\/$/, '')}`, dir: type === '5', type: TYPES[type] ?? `type ${type}`,
      size, offset, mode: octal(header, 100, 8), uid: octal(header, 108, 8), gid: octal(header, 116, 8),
      owner: cstring(header, 265, 32), group: cstring(header, 297, 32), link: extended.linkpath ?? longLink ?? (cstring(header, 157, 100) || null),
      times: { modified: fromUnix(mtime) }, read: () => data.slice(),
    })
    longName = null; longLink = null; extended = {}
  }
  return { entries: entries.filter(entry => entry.path !== '/'), warnings }
}

export function readCpio(b) {
  const entries = [], warnings = []
  let at = 0
  while (at + 110 <= b.length) {
    if (!isCpio(b.subarray(at))) throw new FormatError(`cpio header at offset ${at} has a wrong magic`)
    const field = index => parseInt(text(slice(b, at + 6 + index * 8, 8)), 16)
    const mode = field(1), size = field(6), nameSize = field(11)
    const name = text(slice(b, at + 110, nameSize - 1))
    const offset = (at + 110 + nameSize + 3) & ~3
    if (name === 'TRAILER!!!') break
    need(b, offset, size, 'cpio member')
    const data = b.subarray(offset, offset + size), kind = mode & 0o170000
    entries.push({
      path: `/${name.replace(/^(?:\.?\/)+/, '')}`, dir: kind === 0o040000, type: kind === 0o120000 ? 'symlink' : kind === 0o040000 ? 'directory' : 'file',
      size, offset, mode: mode & 0o7777, uid: field(2), gid: field(3), link: kind === 0o120000 ? text(data) : null,
      times: { modified: fromUnix(field(5)) }, read: () => data.slice(),
    })
    at = (offset + size + 3) & ~3
    if (entries.length >= LIMITS.entries) { warnings.push(`Only the first ${LIMITS.entries} entries were read`); break }
  }
  return { entries: entries.filter(entry => entry.path !== '/.' && entry.path !== '/'), warnings }
}

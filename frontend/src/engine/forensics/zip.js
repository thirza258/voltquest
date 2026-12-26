/** ZIP reader (stored and deflate, no encryption, no ZIP64), driven by the central directory. */
import { FormatError, need, u16, u32, slice, text, latin1 } from './bytes.js'
import { crc32 } from './checksum.js'
import { inflateRaw } from './inflate.js'
import { fromDos, fromUnix } from './time.js'
import { LIMITS } from './limits.js'

export const isZip = b => b.length >= 22 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6))

function findEnd(b) {
  for (let at = b.length - 22; at >= Math.max(0, b.length - 65557); at--) {
    if (b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === 5 && b[at + 3] === 6 && at + 22 + u16(b, at + 20) === b.length) return at
  }
  throw new FormatError('No ZIP end-of-central-directory record')
}

/** Unix times from the "UT" extra field, when a tool stored them. */
function extraTimes(extra) {
  for (let at = 0; at + 4 <= extra.length;) {
    const id = u16(extra, at), size = u16(extra, at + 2)
    if (id === 0x5455 && size >= 5 && (extra[at + 4] & 1)) return fromUnix(u32(extra, at + 5))
    at += 4 + size
  }
  return null
}

export function readZip(b) {
  const end = findEnd(b), count = u16(b, end + 10)
  let at = u32(b, end + 16)
  if (count === 0xffff || at === 0xffffffff) throw new FormatError('ZIP64 archives are not supported')
  const entries = [], warnings = []
  for (let i = 0; i < count; i++) {
    if (entries.length >= LIMITS.entries) { warnings.push(`Only the first ${LIMITS.entries} entries were read`); break }
    need(b, at, 46, 'ZIP directory entry')
    if (u32(b, at) !== 0x02014b50) throw new FormatError(`ZIP directory entry ${i} has a wrong signature`)
    const flags = u16(b, at + 8), method = u16(b, at + 10), nameLength = u16(b, at + 28), extraLength = u16(b, at + 30), commentLength = u16(b, at + 32)
    const rawName = slice(b, at + 46, nameLength)
    const name = (flags & 0x800 ? text : latin1)(rawName).replace(/\\/g, '/')
    const extra = slice(b, at + 46 + nameLength, extraLength)
    const entry = {
      path: `/${name.replace(/^\/+/, '').replace(/\/$/, '')}`, dir: name.endsWith('/'), method, encrypted: Boolean(flags & 1),
      crc32: u32(b, at + 16), compressedSize: u32(b, at + 20), size: u32(b, at + 24), offset: u32(b, at + 42),
      times: { modified: extraTimes(extra) ?? fromDos(u16(b, at + 14), u16(b, at + 12)) },
      host: b[at + 5], attributes: u32(b, at + 38),
    }
    entry.read = () => readEntry(b, entry)
    entries.push(entry)
    at += 46 + nameLength + extraLength + commentLength
  }
  return { entries, warnings }
}

function readEntry(b, entry) {
  if (entry.dir) return new Uint8Array(0)
  if (entry.encrypted) throw new FormatError(`${entry.path} is encrypted`)
  if (entry.size > LIMITS.inflatedBytes) throw new FormatError(`${entry.path} is larger than the ${LIMITS.inflatedBytes}-byte limit`)
  if (u32(b, entry.offset) !== 0x04034b50) throw new FormatError(`${entry.path} has no local header`)
  const start = entry.offset + 30 + u16(b, entry.offset + 26) + u16(b, entry.offset + 28)
  const packed = slice(b, start, entry.compressedSize, entry.path)
  let data
  if (entry.method === 0) data = packed.slice()
  else if (entry.method === 8) data = inflateRaw(packed, { max: Math.max(entry.size, 1) }).data
  else throw new FormatError(`${entry.path} uses compression method ${entry.method}, which is not supported`)
  if (crc32(data) !== entry.crc32) throw new FormatError(`${entry.path} fails its CRC-32 check`)
  return data
}

/** Bounds-checked little/big-endian reads over Uint8Array, text decoding and hex rows. */
export class FormatError extends Error {
  constructor(message) { super(message); this.name = 'FormatError' }
}

export function need(bytes, offset, length, what = 'field') {
  if (!Number.isInteger(offset) || offset < 0 || offset + length > bytes.length) {
    throw new FormatError(`${what} at offset ${offset} needs ${length} bytes; only ${bytes.length} are available`)
  }
}

export const u8 = (b, o) => { need(b, o, 1); return b[o] }
export const i8 = (b, o) => (u8(b, o) << 24) >> 24
export const u16 = (b, o) => { need(b, o, 2); return b[o] | (b[o + 1] << 8) }
export const u24 = (b, o) => { need(b, o, 3); return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) }
export const u32 = (b, o) => { need(b, o, 4); return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 }
export const i32 = (b, o) => u32(b, o) | 0
export const u64 = (b, o) => BigInt(u32(b, o)) | (BigInt(u32(b, o + 4)) << 32n)
export const i64 = (b, o) => BigInt.asIntN(64, u64(b, o))
export const be16 = (b, o) => { need(b, o, 2); return (b[o] << 8) | b[o + 1] }
export const be24 = (b, o) => { need(b, o, 3); return (b[o] << 16) | (b[o + 1] << 8) | b[o + 2] }
export const be32 = (b, o) => { need(b, o, 4); return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 }
export const be64 = (b, o) => (BigInt(be32(b, o)) << 32n) | BigInt(be32(b, o + 4))
export const f64 = (b, o) => { need(b, o, 8); return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true) }
export const bef64 = (b, o) => { need(b, o, 8); return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, false) }
export const bef32 = (b, o) => { need(b, o, 4); return new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, false) }

/** A 64-bit value as a Number; throws instead of losing precision. */
export function safe(value, what = 'value') {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new FormatError(`${what} ${value} is outside the supported range`)
  return Number(value)
}
export const n64 = (b, o, what) => safe(u64(b, o), what)

export function slice(b, offset, length, what) { need(b, offset, length, what); return b.subarray(offset, offset + length) }

const utf8 = new TextDecoder('utf-8'), utf16 = new TextDecoder('utf-16le', { ignoreBOM: true }), win1252 = new TextDecoder('windows-1252')
export const text = bytes => utf8.decode(bytes)
export const text16 = bytes => utf16.decode(bytes)
export const latin1 = bytes => win1252.decode(bytes)
export const encode = value => new TextEncoder().encode(value)

/** Text up to the first NUL. */
export function cstring(b, offset, max = b.length - offset, decode = text) {
  let end = offset
  const stop = Math.min(b.length, offset + max)
  while (end < stop && b[end] !== 0) end++
  return decode(b.subarray(offset, end))
}
export function cstring16(b, offset, maxBytes = b.length - offset) {
  let end = offset
  const stop = Math.min(b.length - 1, offset + maxBytes)
  while (end < stop && (b[end] !== 0 || b[end + 1] !== 0)) end += 2
  return text16(b.subarray(offset, end))
}

export const isAscii = (b, offset, value) => {
  if (offset < 0 || offset + value.length > b.length) return false
  for (let i = 0; i < value.length; i++) if (b[offset + i] !== value.charCodeAt(i)) return false
  return true
}
export function indexOf(b, needle, from = 0, to = b.length) {
  const first = needle[0], last = Math.min(to, b.length) - needle.length
  outer: for (let i = Math.max(0, from); i <= last; i++) {
    if (b[i] !== first) continue
    for (let j = 1; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}
export const isZero = b => { for (let i = 0; i < b.length; i++) if (b[i] !== 0) return false; return true }
export const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i])

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
export function hex(bytes, separator = '') {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += (i && separator ? separator : '') + HEX[bytes[i]]
  return out
}
export function unhex(value) {
  const clean = value.replace(/[\s:-]/g, '')
  if (!/^(?:[0-9a-f]{2})*$/i.test(clean)) throw new FormatError('Hex text needs pairs of 0-9 and a-f')
  return Uint8Array.from(clean.match(/../g) ?? [], pair => parseInt(pair, 16))
}
export const printable = byte => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.')

/** Rows for a hex view. `base` is the offset of `bytes[0]` in the file, so every row shows its true file offset. */
export function hexRows(bytes, base = 0, width = 16) {
  const rows = []
  for (let i = 0; i < bytes.length; i += width) {
    const part = bytes.subarray(i, i + width)
    rows.push({ offset: base + i, hex: Array.from(part, byte => HEX[byte]), ascii: Array.from(part, printable).join('') })
  }
  return rows
}

/** Microsoft GUID layout: first three fields little-endian. */
export function guid(b, o) {
  need(b, o, 16)
  const part = (from, to, reverse) => { const bytes = Array.from(b.subarray(o + from, o + to)); if (reverse) bytes.reverse(); return hex(Uint8Array.from(bytes)) }
  return `${part(0, 4, true)}-${part(4, 6, true)}-${part(6, 8, true)}-${part(8, 10)}-${part(10, 16)}`
}
export const uuid = (b, o) => hex(slice(b, o, 16)).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

export function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

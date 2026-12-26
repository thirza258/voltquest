/** DEFLATE (RFC 1951), zlib (RFC 1950) and gzip (RFC 1952) decoding, bounded by `max` output bytes. */
import { FormatError, cstring, latin1, u16, u32, be32 } from './bytes.js'
import { adler32, crc32 } from './checksum.js'
import { LIMITS } from './limits.js'

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

/** Canonical Huffman decoding tables: count of codes per length and symbols in code order. */
function table(lengths) {
  const count = new Uint16Array(16), offsets = new Uint16Array(16), symbols = new Uint16Array(lengths.length)
  for (const length of lengths) count[length]++
  count[0] = 0
  for (let i = 1; i < 15; i++) offsets[i + 1] = offsets[i] + count[i]
  for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol]) symbols[offsets[lengths[symbol]]++] = symbol
  return { count, symbols }
}
const FIXED = (() => {
  const lengths = new Uint8Array(288)
  for (let i = 0; i < 288; i++) lengths[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8
  return { literal: table(lengths), distance: table(new Uint8Array(30).fill(5)) }
})()

/** Returns `{ data, consumed }`; `consumed` counts input bytes used by the DEFLATE stream. */
export function inflateRaw(input, { max = LIMITS.inflatedBytes } = {}) {
  let out = new Uint8Array(Math.min(max, Math.max(1024, input.length * 4)))
  let size = 0, position = 0, hold = 0, bits = 0
  const fail = message => { throw new FormatError(`DEFLATE data is damaged: ${message}`) }
  function room(extra) {
    if (size + extra <= out.length) return
    if (size + extra > max) throw new FormatError(`Decompressed data exceeds the ${max}-byte limit`)
    const grown = new Uint8Array(Math.min(max, Math.max(out.length * 2, size + extra)))
    grown.set(out.subarray(0, size)); out = grown
  }
  function take(count) {
    while (bits < count) {
      if (position >= input.length) fail('unexpected end')
      hold |= input[position++] << bits; bits += 8
    }
    const value = hold & ((1 << count) - 1)
    hold >>>= count; bits -= count
    return value
  }
  function symbol({ count, symbols }) {
    let code = 0, first = 0, index = 0
    for (let length = 1; length < 16; length++) {
      if (bits === 0) { if (position >= input.length) fail('unexpected end'); hold = input[position++]; bits = 8 }
      code |= hold & 1; hold >>>= 1; bits--
      const n = count[length]
      if (code - n < first) return symbols[index + (code - first)]
      index += n; first = (first + n) << 1; code <<= 1
    }
    return fail('invalid code')
  }
  for (let last = 0; !last;) {
    last = take(1)
    const type = take(2)
    if (type === 0) {
      hold = 0; bits = 0
      const length = u16(input, position), check = u16(input, position + 2)
      if ((length ^ 0xffff) !== check) fail('stored block length')
      position += 4
      if (position + length > input.length) fail('stored block is cut short')
      room(length); out.set(input.subarray(position, position + length), size)
      size += length; position += length
      continue
    }
    if (type === 3) fail('reserved block type')
    let literal = FIXED.literal, distance = FIXED.distance
    if (type === 2) {
      const nl = take(5) + 257, nd = take(5) + 1, nc = take(4) + 4
      const lengths = new Uint8Array(19)
      for (let i = 0; i < nc; i++) lengths[ORDER[i]] = take(3)
      const codes = table(lengths), all = new Uint8Array(nl + nd)
      for (let i = 0; i < nl + nd;) {
        const value = symbol(codes)
        if (value < 16) { all[i++] = value; continue }
        const repeat = value === 16 ? 3 + take(2) : value === 17 ? 3 + take(3) : 11 + take(7)
        if (value === 16 && i === 0) fail('repeat without a previous length')
        if (i + repeat > nl + nd) fail('too many code lengths')
        all.fill(value === 16 ? all[i - 1] : 0, i, i + repeat); i += repeat
      }
      literal = table(all.subarray(0, nl)); distance = table(all.subarray(nl))
    }
    for (;;) {
      const value = symbol(literal)
      if (value < 256) { room(1); out[size++] = value; continue }
      if (value === 256) break
      const l = value - 257
      if (l >= 29) fail('length code')
      const length = LENGTH_BASE[l] + take(LENGTH_EXTRA[l])
      const d = symbol(distance)
      if (d >= 30) fail('distance code')
      const back = DIST_BASE[d] + take(DIST_EXTRA[d])
      if (back > size) fail('distance before the start of the data')
      room(length)
      for (let i = 0; i < length; i++, size++) out[size] = out[size - back]
    }
  }
  return { data: out.slice(0, size), consumed: position }
}

export function inflateZlib(input, options) {
  if (input.length < 6 || (input[0] & 0x0f) !== 8 || ((input[0] << 8) | input[1]) % 31 !== 0) throw new FormatError('Not a zlib stream')
  const { data, consumed } = inflateRaw(input.subarray(2), options)
  const stored = consumed + 6 <= input.length ? be32(input, consumed + 2) : null
  return { data, consumed: consumed + 6, checksumOk: stored === null ? null : stored === adler32(data) }
}

export function gunzip(input, options) {
  if (input.length < 18 || input[0] !== 0x1f || input[1] !== 0x8b || input[2] !== 8) throw new FormatError('Not a gzip file')
  const flags = input[3], mtime = u32(input, 4)
  let at = 10, name = null
  if (flags & 4) at += 2 + u16(input, at)
  if (flags & 8) { name = cstring(input, at, 1024, latin1); at += name.length + 1 }
  if (flags & 16) { while (input[at++] !== 0) if (at >= input.length) throw new FormatError('gzip comment is not terminated') }
  if (flags & 2) at += 2
  const { data, consumed } = inflateRaw(input.subarray(at), options)
  const end = at + consumed
  return { data, name, mtime, checksumOk: end + 4 <= input.length ? u32(input, end) === crc32(data) : null, consumed: end + 8 }
}

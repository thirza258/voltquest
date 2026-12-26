/**
 * MAM files: since Windows 10, prefetch files are compressed with XPRESS Huffman (MS-XCA 2.2). Each block of 64 KiB starts
 * with the code lengths of 512 symbols: 256 literals, and 256 pairs of match length and number of offset bits.
 */
import { FormatError, need, u16, u32 } from '../bytes.js'

const MAX = 16 * 1024 * 1024, BLOCK = 65536
const broken = () => new FormatError('The compressed data of this MAM file is damaged')

/** Code lengths to a lookup table with one entry per possible 15 bits. Codes are assigned by length, then by symbol. */
function lookup(b, at) {
  const lengths = new Uint8Array(512), table = new Uint16Array(32768)
  for (let i = 0; i < 256; i++) { lengths[i * 2] = b[at + i] & 15; lengths[i * 2 + 1] = b[at + i] >> 4 }
  let next = 0
  for (let length = 1; length <= 15; length++) {
    for (let symbol = 0; symbol < 512; symbol++) {
      if (lengths[symbol] !== length) continue
      const span = 1 << (15 - length)
      if (next + span > 32768) throw broken()
      table.fill(symbol, next, next + span); next += span
    }
  }
  return { lengths, table }
}

export function expandXpress(b, at, size) {
  const out = new Uint8Array(size)
  let to = 0
  while (to < size) {
    need(b, at, 260, 'compressed block')
    const { lengths, table } = lookup(b, at), end = to + BLOCK
    let bits = ((u16(b, at + 256) << 16) | u16(b, at + 258)) >>> 0, spare = 16
    at += 260
    // The bit reader always holds at least 16 bits. Reading past the end is an error unless the output is complete.
    const skip = count => {
      bits = (bits << count) >>> 0; spare -= count
      if (spare < 0) { if (at + 2 > b.length + 4) throw broken(); bits = (bits | ((at + 2 <= b.length ? u16(b, at) : 0) << -spare)) >>> 0; at += 2; spare += 16 }
    }
    while (to < end && to < size) {
      const symbol = table[bits >>> 17], length = lengths[symbol]
      if (!length) throw broken()
      skip(length)
      if (symbol < 256) { out[to++] = symbol; continue }
      const offsetBits = (symbol - 256) >> 4
      let count = symbol & 15
      if (count === 15) {
        need(b, at, 1, 'match length'); count = b[at++]
        if (count === 255) { need(b, at, 2, 'match length'); count = u16(b, at); at += 2; if (count < 15) throw broken() } else count += 15
      }
      count += 3
      const offset = offsetBits ? (bits >>> (32 - offsetBits)) + (1 << offsetBits) : 1
      if (offsetBits) skip(offsetBits)
      if (offset > to) throw broken()
      for (const last = Math.min(size, to + count); to < last; to++) out[to] = out[to - offset]
    }
  }
  return out
}

export function expandMam(bytes) {
  need(bytes, 0, 8, 'MAM header')
  // The fourth byte is 0x04 for XPRESS Huffman. 0x84 adds a checksum in front of the data (seen in SuperFetch files).
  if (u32(bytes, 0) !== 0x044d414d) throw new FormatError('This MAM file uses a compression this reader does not know')
  const size = u32(bytes, 4)
  if (size > MAX) throw new FormatError(`The MAM header announces ${size} bytes, more than any prefetch file holds`)
  return expandXpress(bytes, 8, size)
}

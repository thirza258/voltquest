/** Shared by the packet dissectors: the protocol tree, address text and the Internet checksum. */
import { be16, hex, need, slice } from '../bytes.js'

/**
 * One line of the protocol tree. `name` is the Wireshark display-filter name when Wireshark has one, so a learner can
 * use the same name in both tools. `offset` counts from the start of the buffer the layer was read from.
 */
export class Field {
  constructor(name, label, value, offset, length) { Object.assign(this, { name, label, value, offset, length }) }
  add(name, label, value, offset, length) { const field = new Field(name, label, value, offset, length); (this.fields ??= []).push(field); return field }
}

export const macText = (b, o) => hex(slice(b, o, 6), ':')
export const hex16 = value => `0x${value.toString(16).padStart(4, '0')}`
export const hex8 = value => `0x${value.toString(16).padStart(2, '0')}`

/** IPv4 dotted decimal or IPv6 as RFC 5952 writes it: the longest run of zero groups becomes "::". */
export function ipText(bytes) {
  if (bytes.length === 4) return bytes.join('.')
  const groups = Array.from({ length: 8 }, (_, i) => be16(bytes, i * 2))
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) return `::ffff:${bytes.subarray(12).join('.')}`
  let best = -1, size = 1
  for (let i = 0; i < 8; i++) { let end = i; while (end < 8 && groups[end] === 0) end++; if (end - i > size) { best = i; size = end - i } i = Math.max(i, end - 1) }
  const words = groups.map(group => group.toString(16))
  return best < 0 ? words.join(':') : `${words.slice(0, best).join(':')}::${words.slice(best + size).join(':')}`
}
export const ip4 = (b, o) => ipText(slice(b, o, 4))
export const ip6 = (b, o) => ipText(slice(b, o, 16))

/** Sum of 16-bit words, before folding. `from` must be even relative to the start of the checksummed data. */
export function sumWords(b, from, to) {
  need(b, from, to - from, 'checksummed data')
  let sum = 0
  for (let i = from; i + 1 < to; i += 2) sum += (b[i] << 8) | b[i + 1]
  return (to - from) % 2 ? sum + (b[to - 1] << 8) : sum
}
export function foldSum(sum) { while (sum > 0xffff) sum = (sum & 0xffff) + Math.floor(sum / 65536); return sum }
/** The value a correct checksum field would hold, given the stored one and the sum over everything including it. */
export const expectedChecksum = (sum, stored) => ~foldSum(sum + (~stored & 0xffff)) & 0xffff

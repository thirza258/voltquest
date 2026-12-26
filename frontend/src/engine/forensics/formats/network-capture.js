/**
 * PCAP (microsecond and nanosecond, either byte order) and PCAPNG files: frames with exact times, interfaces, comments and
 * resolved names. A file that ends early or has a damaged record keeps the frames before the damage and says so.
 */
import { FormatError, be16, be32, need, slice, text, u16, u32 } from '../bytes.js'
import { ipText } from './network-fields.js'
import { fromUnixNs, fromUnixUs } from '../time.js'
import { LIMITS } from '../limits.js'

export const LINK_TYPES = { 0: 'BSD loopback', 1: 'Ethernet', 12: 'Raw IP', 14: 'Raw IP', 101: 'Raw IP', 105: 'IEEE 802.11', 108: 'OpenBSD loopback', 113: 'Linux cooked v1', 127: 'IEEE 802.11 radiotap', 228: 'Raw IPv4', 229: 'Raw IPv6', 276: 'Linux cooked v2' }
/** Longest record a reader should believe: libpcap's own limit for a captured packet. */
const MAX_CAPTURED = 262144
const reader = big => big ? { r16: be16, r32: be32 } : { r16: u16, r32: u32 }
const seconds = (value, base, exponent) => exponent === 0n ? '1 s' : base === 2n ? `1/2^${exponent} s` : { 3: '1 ms', 6: '1 µs', 9: '1 ns' }[exponent] ?? `1/10^${exponent} s`

function readPcap(b) {
  const magic = be32(b, 0), big = magic === 0xa1b2c3d4 || magic === 0xa1b23c4d, nano = magic === 0xa1b23c4d || magic === 0x4d3cb2a1
  const { r16, r32 } = reader(big), frames = [], warnings = []
  need(b, 0, 24, 'PCAP header')
  const snaplen = r32(b, 16), linktype = r32(b, 20) & 0x0fffffff
  let at = 24
  while (at < b.length) {
    if (frames.length >= LIMITS.frames) { warnings.push(`Only the first ${LIMITS.frames} frames were read`); break }
    if (at + 16 > b.length) { warnings.push(`The file ends inside the header of record ${frames.length + 1}`); break }
    const captured = r32(b, at + 8), length = r32(b, at + 12), offset = at + 16
    if (captured > MAX_CAPTURED) { warnings.push(`Record ${frames.length + 1} claims ${captured} captured bytes, which is not plausible. Reading stopped at offset ${at}`); break }
    if (offset + captured > b.length) { warnings.push(`The file ends inside record ${frames.length + 1}: ${b.length - offset} of ${captured} bytes are present, and the record is not listed`); break }
    const whole = BigInt(r32(b, at)), part = BigInt(r32(b, at + 4)), ns = whole * 1000000000n + (nano ? part : part * 1000n)
    frames.push({ number: frames.length + 1, ns, stamp: nano ? fromUnixNs(ns) : fromUnixUs(ns / 1000n), offset, captured, length, linktype, interface: 0, comment: '', data: b.subarray(offset, offset + captured) })
    at = offset + captured
  }
  return {
    format: 'pcap', frames, warnings, names: new Map(),
    interfaces: [{ id: 0, linktype, snaplen, resolution: nano ? '1 ns' : '1 µs' }],
    info: { Format: `PCAP ${r16(b, 4)}.${r16(b, 6)}`, 'Byte order': big ? 'big-endian' : 'little-endian', 'Time resolution': nano ? '1 ns' : '1 µs', 'Longest captured frame (snap length)': snaplen },
  }
}

/** Options are (code, length, value) triples padded to 32 bits; code 0 ends the list. */
function options(b, at, end, { r16 }) {
  const out = []
  while (at + 4 <= end) {
    const code = r16(b, at), size = r16(b, at + 2)
    if (code === 0) break
    if (at + 4 + size > end) break
    out.push([code, b.subarray(at + 4, at + 4 + size)])
    at += 4 + size + (-size & 3)
  }
  return out
}
const optionText = (list, code) => { const found = list.filter(([key]) => key === code); return found.map(([, value]) => text(value).replace(/\0+$/, '')).join('\n') }

function readPcapng(b) {
  const frames = [], warnings = [], interfaces = [], names = new Map(), info = { Format: 'PCAPNG' }, skipped = new Map()
  let io = reader(false), section = 0, local = [], at = 0, secrets = 0
  const value64 = o => (BigInt(io.r32(b, o)) << 32n) | BigInt(io.r32(b, o + 4))
  const toNs = (ticks, face) => (face.base === 10n && face.exponent <= 9n ? ticks * 10n ** (9n - face.exponent) : (ticks * 1000000000n) / face.base ** face.exponent) + face.shift
  function push(face, ns, offset, captured, length, comment) {
    // Microsecond interfaces keep microsecond stamps, so a time never shows digits the file does not hold.
    frames.push({ number: frames.length + 1, ns, stamp: ns === null ? null : face.base === 10n && face.exponent <= 6n ? fromUnixUs(ns / 1000n) : fromUnixNs(ns), offset, captured, length, linktype: face.linktype, interface: face.id, comment, data: b.subarray(offset, offset + captured) })
  }
  while (at < b.length) {
    if (frames.length >= LIMITS.frames) { warnings.push(`Only the first ${LIMITS.frames} frames were read`); break }
    if (at + 12 > b.length) { warnings.push(`The file ends inside a block header at offset ${at}`); break }
    if (be32(b, at) === 0x0a0d0d0a) {
      const order = be32(b, at + 8)
      if (order !== 0x1a2b3c4d && order !== 0x4d3c2b1a) { if (!section) throw new FormatError('The PCAPNG section header has no byte-order mark'); warnings.push(`The section header at offset ${at} is damaged`); break }
      io = reader(order === 0x1a2b3c4d)
    }
    const type = io.r32(b, at), total = io.r32(b, at + 4), body = at + 8, end = at + total - 4
    if (total < 12 || total & 3 || at + total > b.length) { warnings.push(at + total > b.length && total >= 12 ? `The file ends inside the block at offset ${at}` : `The block at offset ${at} has an impossible length (${total})`); break }
    if (io.r32(b, end) !== total) warnings.push(`The block at offset ${at} repeats a different length at its end`)
    if (type === 0x0a0d0d0a) {
      section++; local = []
      const list = options(b, body + 16, end, io), suffix = section > 1 ? ` (section ${section})` : ''
      if (section === 1) Object.assign(info, { 'Byte order': io.r32 === be32 ? 'big-endian' : 'little-endian' })
      for (const [code, label] of [[2, 'Capture hardware'], [3, 'Operating system'], [4, 'Capture application'], [1, 'Section comment']]) if (optionText(list, code)) info[`${label}${suffix}`] = optionText(list, code)
    } else if (type === 1) {
      const list = options(b, body + 8, end, io), raw = list.find(([code]) => code === 9)?.[1]?.[0] ?? 6
      const shift = list.find(([code, value]) => code === 14 && value.length === 8)?.[1]
      const face = {
        id: interfaces.length, linktype: io.r16(b, body), snaplen: io.r32(b, body + 4), name: optionText(list, 2), description: optionText(list, 3), system: optionText(list, 12), hardware: optionText(list, 15),
        filter: optionText(list, 11).replace(/^\0/, ''), base: raw & 0x80 ? 2n : 10n, exponent: BigInt(raw & 0x7f), shift: shift ? BigInt.asIntN(64, io.r32 === be32 ? (BigInt(be32(shift, 0)) << 32n) | BigInt(be32(shift, 4)) : (BigInt(u32(shift, 4)) << 32n) | BigInt(u32(shift, 0))) * 1000000000n : 0n,
      }
      face.resolution = seconds(raw, face.base, face.exponent)
      interfaces.push(face); local.push(face)
    } else if (type === 6 || type === 2) {
      // Enhanced packet block, or the packet block it replaced (16-bit interface number and a drop counter).
      need(b, body, 20, 'packet block')
      const face = local[type === 6 ? io.r32(b, body) : io.r16(b, body)], captured = io.r32(b, body + 12), length = io.r32(b, body + 16)
      if (!face) { warnings.push(`The packet at offset ${at} names an interface that is not described`); at += total; continue }
      if (body + 20 + captured > end) { warnings.push(`The packet at offset ${at} claims more bytes than its block holds`); at += total; continue }
      push(face, toNs(value64(body + 4), face), body + 20, captured, length, optionText(options(b, body + 20 + captured + (-captured & 3), end, io), 1))
    } else if (type === 3) {
      const face = local[0], length = io.r32(b, body), captured = Math.min(length, end - body - 4, face?.snaplen || Infinity)
      if (face) push(face, null, body + 4, captured, length, '')
      else warnings.push(`The packet at offset ${at} has no interface description`)
    } else if (type === 4) {
      for (let o = body; o + 4 <= end;) {
        const kind = io.r16(b, o), size = io.r16(b, o + 2), width = kind === 1 ? 4 : 16
        if (kind === 0 || o + 4 + size > end) break
        if ((kind === 1 || kind === 2) && size > width) names.set(ipText(slice(b, o + 4, width)), text(b.subarray(o + 4 + width, o + 4 + size)).split('\0').filter(Boolean).join(', '))
        o += 4 + size + (-size & 3)
      }
    } else if (type === 5) {
      const face = local[io.r32(b, body)], list = options(b, body + 12, end, io), count = code => { const value = list.find(([key, data]) => key === code && data.length === 8)?.[1]; return value ? Number(io.r32 === be32 ? (BigInt(be32(value, 0)) << 32n) | BigInt(be32(value, 4)) : (BigInt(u32(value, 4)) << 32n) | BigInt(u32(value, 0))) : null }
      if (face) Object.assign(face, { received: count(4), dropped: count(5) })
    } else if (type === 10) secrets++
    else skipped.set(type, (skipped.get(type) ?? 0) + 1)
    at += total
  }
  if (!section) throw new FormatError('Not a PCAPNG file')
  for (const face of interfaces) {
    const label = `Interface ${face.id}`
    info[label] = [face.name, face.description, LINK_TYPES[face.linktype] ?? `link type ${face.linktype}`, `time resolution ${face.resolution}`, face.filter && `capture filter "${face.filter}"`, face.system].filter(Boolean).join(', ')
    if (Number.isFinite(face.received)) info[`${label} statistics`] = `${face.received} frames received, ${face.dropped ?? 'unknown'} dropped`
    if (face.dropped) warnings.push(`Interface ${face.id} reports ${face.dropped} dropped frames: traffic that was on the network is missing from this capture`)
  }
  if (names.size) info['Names stored in the capture'] = [...names].slice(0, 20).map(([address, name]) => `${address} = ${name}`).join('; ')
  if (secrets) warnings.push('The capture contains TLS decryption secrets. This workbench does not decrypt traffic')
  if (skipped.size) warnings.push(`Blocks that were not decoded: ${[...skipped].map(([type, count]) => `${count} of type 0x${type.toString(16)}`).join(', ')}`)
  return { format: 'pcapng', frames, warnings, names, interfaces, info }
}

/** `{ format, frames, interfaces, names, info, warnings }`. Frame: `{ number, ns, stamp, offset, captured, length, linktype, interface, comment, data }`. */
export function readCapture(b) {
  need(b, 0, 12, 'capture header')
  const magic = be32(b, 0)
  if (magic === 0x0a0d0d0a) return readPcapng(b)
  if ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(magic)) return readPcap(b)
  throw new FormatError('Not a PCAP or PCAPNG file')
}

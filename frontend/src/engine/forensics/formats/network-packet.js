/**
 * One frame from the link layer up to TCP, UDP, ICMP and ARP. `decode` reads the headers once and keeps values with their
 * offsets; `describe` turns the same headers into protocol tree fields when a learner opens the frame. IP fragments are
 * shown but not put back together, and a payload always ends where IP says it ends, so Ethernet padding is not data.
 */
import { FormatError, be16, be24, be32, hex, isZero, need, slice } from '../bytes.js'
import { expectedChecksum, foldSum, hex16, hex8, ip4, ip6, macText, sumWords } from './network-fields.js'

export const ETHER_TYPES = { 0x0800: 'IPv4', 0x0806: 'ARP', 0x8100: '802.1Q Virtual LAN', 0x86dd: 'IPv6', 0x8863: 'PPPoE Discovery', 0x8864: 'PPPoE Session', 0x88a8: '802.1ad Provider Bridge', 0x888e: '802.1X Authentication', 0x88cc: '802.1 Link Layer Discovery Protocol (LLDP)' }
export const IP_PROTOCOLS = { 0: 'IPv6 Hop-by-Hop Option', 1: 'ICMP', 2: 'IGMP', 4: 'IPIP', 6: 'TCP', 17: 'UDP', 41: 'IPv6', 43: 'Routing Header for IPv6', 44: 'Fragment Header for IPv6', 47: 'Generic Routing Encapsulation', 50: 'Encap Security Payload', 51: 'Authentication Header', 58: 'IPv6-ICMP', 59: 'No Next Header for IPv6', 60: 'Destination Options for IPv6', 89: 'OSPF IGP', 103: 'PIM', 112: 'VRRP', 132: 'SCTP' }
const SHORT = { 2: 'IGMP', 47: 'GRE', 50: 'ESP', 51: 'AH', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 132: 'SCTP' }
export const FLAG = { FIN: 1, SYN: 2, RST: 4, PSH: 8, ACK: 16 }
const FLAG_NAMES = ['FIN', 'SYN', 'RST', 'PSH', 'ACK', 'URG', 'ECE', 'CWR', 'AE']
const ARP_CODES = { 1: 'request', 2: 'reply', 3: 'reverse request', 4: 'reverse reply' }
const ICMP_TYPES = { 0: 'Echo (ping) reply', 3: 'Destination unreachable', 4: 'Source quench', 5: 'Redirect', 8: 'Echo (ping) request', 9: 'Router advertisement', 10: 'Router solicitation', 11: 'Time-to-live exceeded', 12: 'Parameter problem', 13: 'Timestamp request', 14: 'Timestamp reply' }
const ICMP_CODES = {
  3: ['Network unreachable', 'Host unreachable', 'Protocol unreachable', 'Port unreachable', 'Fragmentation needed', 'Source route failed', 'Destination network unknown', 'Destination host unknown', 'Source host isolated', 'Network administratively prohibited', 'Host administratively prohibited', 'Network unreachable for TOS', 'Host unreachable for TOS', 'Communication administratively filtered'],
  5: ['Redirect for network', 'Redirect for host', 'Redirect for TOS and network', 'Redirect for TOS and host'],
  11: ['Time to live exceeded in transit', 'Fragment reassembly time exceeded'],
}
const ICMP6_TYPES = { 1: 'Destination Unreachable', 2: 'Packet Too Big', 3: 'Time Exceeded', 4: 'Parameter Problem', 128: 'Echo (ping) request', 129: 'Echo (ping) reply', 130: 'Multicast Listener Query', 131: 'Multicast Listener Report', 132: 'Multicast Listener Done', 133: 'Router Solicitation', 134: 'Router Advertisement', 135: 'Neighbor Solicitation', 136: 'Neighbor Advertisement', 137: 'Redirect', 143: 'Multicast Listener Report Message v2' }
const ICMP6_CODES = { 1: ['no route to destination', 'Administratively prohibited', 'Beyond scope of source address', 'Address unreachable', 'Port unreachable', 'Source address failed ingress/egress policy', 'Reject route to destination'], 3: ['hop limit exceeded in transit', 'fragment reassembly time exceeded'] }
const OPTION_NAMES = { 0: 'End of Option List (EOL)', 1: 'No-Operation (NOP)', 2: 'Maximum segment size', 3: 'Window scale', 4: 'SACK permitted', 5: 'SACK', 8: 'Timestamps', 28: 'User Timeout', 29: 'TCP Authentication Option', 30: 'Multipath TCP', 34: 'TCP Fast Open' }
const FAMILIES = { 2: 0x0800, 10: 0x86dd, 24: 0x86dd, 28: 0x86dd, 30: 0x86dd }
const COOKED = ['Unicast to us', 'Broadcast', 'Multicast', 'Unicast to another host', 'Sent by us']

const named = (table, value) => table[value] ?? 'Unknown'
/** Names Wireshark uses for IPv6 extension headers in display filters. */
const EXTENSION_FIELDS = { 0: 'ipv6.hopopts', 43: 'ipv6.routing', 44: 'ipv6.fraghdr', 60: 'ipv6.dstopts' }
export const flagText = flags => FLAG_NAMES.filter((_, i) => flags & (1 << i)).join(', ')
export const icmpName = layer => layer.kind === 'icmp' ? ICMP_TYPES[layer.type] : ICMP6_TYPES[layer.type]
const icmpCode = layer => (layer.kind === 'icmp' ? ICMP_CODES : ICMP6_CODES)[layer.type]?.[layer.code]

function push(p, kind, at, end, values) { const layer = { kind, at, end, ...values }; p.layers.push(layer); return layer }

/**
 * Compares a stored checksum with the data. A sending system often leaves the sum to its network card, so a capture made on
 * that system holds only the pseudo-header sum (`partial`), or a value that never was on the wire.
 */
function check(p, b, at, stop, field, pseudo) {
  const stored = be16(b, field)
  if (stop > b.length) return { stored, state: 'unchecked', why: p.cutAt < Infinity ? 'the captured frame is cut short' : 'IP announces more data than the frame holds' }
  const sum = pseudo + sumWords(b, at, stop), expected = expectedChecksum(sum, stored)
  return { stored, expected, state: foldSum(sum) === 0xffff ? 'good' : pseudo && stored === foldSum(pseudo) ? 'partial' : 'bad' }
}
const checkText = ({ stored, expected, state, why }) => `${hex16(stored)} ${state === 'good' ? '[correct]' : state === 'partial' ? `[holds only the pseudo-header sum, not ${hex16(expected)}; the network card fills in the rest (checksum offload)]` : state === 'bad' ? `[incorrect, should be ${hex16(expected)}; if this computer sent the frame, checksum offload is the common reason]` : `[not checked: ${why}]`}`
const STATUS = { good: 'Good', partial: 'Partial', bad: 'Bad', unchecked: 'Unverified', absent: 'Not present' }

// -- link layer ---------------------------------------------------------------------------------
function network(p, b, type, at, stop) {
  const next = { 0x0800: ipv4, 0x86dd: ipv6, 0x0806: arp, 0x8100: vlan, 0x88a8: vlan }[type]
  if (next) return next(p, b, at, stop)
  p.protocol = ETHER_TYPES[type] ? ({ 0x88cc: 'LLDP', 0x888e: 'EAPOL', 0x8863: 'PPPoED', 0x8864: 'PPPoES' })[type] : hex16(type)
  p.info = `${ETHER_TYPES[type] ?? `Ethernet type ${hex16(type)}`} (not decoded)`
  push(p, 'data', at, stop, {})
}
function ethernet(p, b, at, stop) {
  const type = be16(b, at + 12)
  p.src = macText(b, at + 6); p.dst = macText(b, at)
  push(p, 'eth', at, at + 14, { dst: p.dst, src: p.src, type })
  if (type >= 1536) return network(p, b, type, at + 14, stop)
  p.protocol = 'LLC'; p.info = `802.3 frame, ${type} bytes (not decoded)`
  push(p, 'data', at + 14, Math.min(stop, at + 14 + type), {})
}
function vlan(p, b, at, stop) {
  const tag = be16(b, at), type = be16(b, at + 2)
  push(p, 'vlan', at, at + 4, { priority: tag >> 13, dei: (tag >> 12) & 1, id: tag & 0xfff, type })
  network(p, b, type, at + 4, stop)
}
function loopback(p, b, at, stop) {
  need(b, at, 4, 'loopback header')
  const family = b[at] ? b[at] : b[at + 3]  // written in the byte order of the capturing computer
  push(p, 'null', at, at + 4, { family })
  if (!FAMILIES[family]) { p.protocol = 'NULL'; p.info = `Address family ${family} (not decoded)`; return }
  network(p, b, FAMILIES[family], at + 4, stop)
}
function rawIp(p, b, at, stop) { need(b, at, 1, 'IP header'); network(p, b, b[at] >> 4 === 6 ? 0x86dd : 0x0800, at, stop) }
function cooked(p, b, at, stop, second) {
  const head = second ? 20 : 16
  need(b, at, head, 'cooked header')
  const type = be16(b, second ? at : at + 14), packet = second ? b[at + 10] : be16(b, at), size = Math.min(8, second ? b[at + 11] : be16(b, at + 4)), address = at + (second ? 12 : 6)
  p.src = size === 6 ? macText(b, address) : ''
  push(p, 'sll', at, at + head, { second, type, packet, size, address, hardware: be16(b, second ? at + 8 : at + 2), index: second ? be32(b, at + 4) : null })
  network(p, b, type, at + head, stop)
}
const LINKS = { 0: loopback, 1: ethernet, 12: rawIp, 14: rawIp, 101: rawIp, 108: loopback, 113: (p, b, at, stop) => cooked(p, b, at, stop, false), 228: rawIp, 229: rawIp, 276: (p, b, at, stop) => cooked(p, b, at, stop, true) }

// -- network layer ------------------------------------------------------------------------------
function arp(p, b, at) {
  const hardware = be16(b, at), protocol = be16(b, at + 2), hl = b[at + 4], pl = b[at + 5], opcode = be16(b, at + 6), end = at + 8 + 2 * (hl + pl)
  need(b, at, end - at, 'ARP packet')
  p.protocol = 'ARP'; p.stop = end
  const layer = push(p, 'arp', at, end, { hardware, protocol, hl, pl, opcode })
  if (hl !== 6 || pl !== 4) { p.info = `ARP ${named(ARP_CODES, opcode)} for another address type (not decoded)`; return }
  Object.assign(layer, { senderMac: macText(b, at + 8), senderIp: ip4(b, at + 14), targetMac: macText(b, at + 18), targetIp: ip4(b, at + 24) })
  const { senderMac, senderIp, targetIp } = layer, same = senderIp === targetIp
  p.info = opcode === 1 ? same ? `ARP Announcement for ${targetIp}` : senderIp === '0.0.0.0' ? `Who has ${targetIp}? (ARP Probe)` : `Who has ${targetIp}? Tell ${senderIp}` : opcode === 2 ? same ? `Gratuitous ARP for ${senderIp} (Reply)` : `${senderIp} is at ${senderMac}` : `ARP ${named(ARP_CODES, opcode)}`
}

function ipv4(p, b, at, stop) {
  need(b, at, 20, 'IPv4 header')
  const head = (b[at] & 15) * 4, total = be16(b, at + 2), part = be16(b, at + 6), protocol = b[at + 9]
  if (b[at] >> 4 !== 4 || head < 20) throw new FormatError(`The IPv4 header at offset ${at} is not valid`)
  need(b, at, head, 'IPv4 header')
  // Total length 0 appears when the sending system leaves segmentation to the card; the frame length is all there is then.
  const end = at + (total || p.frame.length - at), sum = check(p, b, at, at + head, at + 10, 0)
  const layer = push(p, 'ip', at, at + head, { version: 4, tos: b[at + 1], total, id: be16(b, at + 4), flags: part >> 13, fragment: (part & 0x1fff) * 8, ttl: b[at + 8], protocol, sum, src: ip4(b, at + 12), dst: ip4(b, at + 16), stop: end })
  if (total && total < head) throw new FormatError(`The IPv4 total length (${total}) is smaller than the header`)
  p.src = layer.src; p.dst = layer.dst; p.ip = layer; p.stop = Math.min(stop, end)
  if (sum.state === 'bad') p.notes.push('IPv4 header checksum incorrect')
  if (layer.fragment || layer.flags & 1) { fragment(p, b, at + head, protocol, layer.fragment, layer.id); return }
  transport(p, b, protocol, at + head, end)
}
function fragment(p, b, at, protocol, offset, id) {
  p.protocol = p.ip.version === 4 ? 'IPv4' : 'IPv6'
  p.info = `Fragmented IP protocol (proto=${IP_PROTOCOLS[protocol] ?? protocol} ${protocol}, off=${offset}, ID=${id.toString(16).padStart(4, '0')})`
  p.fragment = true
  push(p, 'data', at, p.stop, {})
}
const EXTENSIONS = { 0: 'Hop-by-Hop Options', 43: 'Routing Header', 44: 'Fragment Header', 51: 'Authentication Header', 60: 'Destination Options', 135: 'Mobility Header' }
function ipv6(p, b, at, stop) {
  need(b, at, 40, 'IPv6 header')
  if (b[at] >> 4 !== 6) throw new FormatError(`The IPv6 header at offset ${at} is not valid`)
  const plen = be16(b, at + 4), end = at + 40 + plen
  const layer = push(p, 'ipv6', at, at + 40, { version: 6, tclass: (be16(b, at) >> 4) & 0xff, flow: be24(b, at + 1) & 0xfffff, plen, next: b[at + 6], ttl: b[at + 7], src: ip6(b, at + 8), dst: ip6(b, at + 24), stop: end })
  p.src = layer.src; p.dst = layer.dst; p.ip = layer; p.stop = Math.min(stop, end)
  let next = layer.next, o = at + 40
  for (let i = 0; EXTENSIONS[next] && i < 12; i++) {
    need(b, o, 8, 'IPv6 extension header')
    const size = next === 44 ? 8 : next === 51 ? (b[o + 1] + 2) * 4 : (b[o + 1] + 1) * 8, kind = next
    need(b, o, size, 'IPv6 extension header')
    push(p, 'ip6ext', o, o + size, { type: kind, next: b[o] })
    next = b[o]; o += size
    if (kind === 44 && (be16(b, o - 6) & 0xfff9)) { fragment(p, b, o, next, be16(b, o - 6) & 0xfff8, be32(b, o - 4)); return }
  }
  layer.protocol = next
  transport(p, b, next, o, end)
}

// -- transport layer ----------------------------------------------------------------------------
function transport(p, b, protocol, at, stop) {
  const next = { 1: icmp, 6: tcp, 17: udp, 58: icmp6 }[protocol]
  if (next) return next(p, b, at, stop)
  p.protocol = SHORT[protocol] ?? (p.ip.version === 4 ? 'IPv4' : 'IPv6')
  p.info = `${IP_PROTOCOLS[protocol] ?? 'Protocol'} (${protocol})`
  push(p, 'data', at, p.stop, {})
}
/** Sum over the pseudo-header that TCP, UDP and ICMPv6 checksums cover: both addresses, the protocol and the length. */
function pseudoSum(p, b, protocol, length) {
  const { at, version } = p.ip
  return sumWords(b, version === 4 ? at + 12 : at + 8, version === 4 ? at + 20 : at + 40) + protocol + (length >>> 16) + (length & 0xffff)
}
function icmp(p, b, at, stop) {
  need(b, at, 8, 'ICMP header')
  const type = b[at], code = b[at + 1], sum = check(p, b, at, stop, at + 2, 0), echo = type === 8 || type === 0
  p.protocol = 'ICMP'
  p.icmp = push(p, 'icmp', at, p.stop, { type, code, sum, echo, ident: be16(b, at + 4), seq: be16(b, at + 6), dataAt: at + 8 })
  const { ident, seq } = p.icmp
  p.info = echo ? `${ICMP_TYPES[type].padEnd(20)} id=${hex16(ident)}, seq=${seq}/${((seq & 0xff) << 8) | (seq >> 8)}, ttl=${p.ip.ttl}` : `${ICMP_TYPES[type] ?? `Type ${type}`}${icmpCode(p.icmp) ? ` (${icmpCode(p.icmp)})` : ''}`
  if (sum.state === 'bad') p.notes.push('ICMP checksum incorrect')
  if ([3, 4, 5, 11, 12].includes(type)) quoted(p, b, at + 8)
}
function icmp6(p, b, at, stop) {
  need(b, at, 4, 'ICMPv6 header')
  const type = b[at], code = b[at + 1], sum = check(p, b, at, stop, at + 2, pseudoSum(p, b, 58, stop - at)), echo = type === 128 || type === 129
  p.protocol = 'ICMPv6'
  p.icmp = push(p, 'icmpv6', at, p.stop, { type, code, sum, echo, ident: 0, seq: 0, dataAt: Math.min(p.stop, at + 8) })
  if (sum.state === 'bad') p.notes.push('ICMPv6 checksum incorrect')
  const name = ICMP6_TYPES[type] ?? `Type ${type}`
  if (echo) {
    p.icmp.ident = be16(b, at + 4); p.icmp.seq = be16(b, at + 6)
    p.info = `${name} id=${hex16(p.icmp.ident)}, seq=${p.icmp.seq}, hop limit=${p.ip.ttl}`
  } else if (type >= 133 && type <= 136) {
    // Neighbour discovery, the IPv6 counterpart of ARP: the target address, and a link address in option 1 or 2.
    const start = at + { 133: 8, 134: 16, 135: 24, 136: 24 }[type], target = type >= 135 ? ip6(b, at + 8) : ''
    for (let o = start; o + 8 <= p.stop && b[o + 1]; o += b[o + 1] * 8) if (b[o] === 1 || b[o] === 2) { Object.assign(p.icmp, { mac: macText(b, o + 2), macAt: o + 2 }); break }
    const flags = type === 136 ? [[0x80, 'rtr'], [0x40, 'sol'], [0x20, 'ovr']].filter(([mask]) => b[at + 4] & mask).map(([, text]) => text).join(', ') : ''
    p.icmp.target = target; p.icmp.dataAt = start
    p.info = type === 136 ? `${name} ${target}${flags ? ` (${flags})` : ''}${p.icmp.mac ? ` is at ${p.icmp.mac}` : ''}` : `${name}${target ? ` for ${target}` : ''}${p.icmp.mac ? ` from ${p.icmp.mac}` : ''}`
  } else p.info = `${name}${icmpCode(p.icmp) ? ` (${icmpCode(p.icmp)})` : ''}`
  if (type >= 1 && type <= 4) quoted(p, b, at + 8)
}
/** An ICMP error repeats the start of the packet it is about; those headers belong to the earlier packet, not to this frame. */
function quoted(p, b, at) {
  const inner = blank(p.frame)
  inner.inner = true
  try { rawIp(inner, b, at, p.stop) } catch (error) { if (!(error instanceof FormatError)) throw error }
  for (const layer of inner.layers) if (layer.kind !== 'data') p.layers.push({ ...layer, quoted: true })
}
function udp(p, b, at, stop) {
  need(b, at, 8, 'UDP header')
  const length = be16(b, at + 4), end = length >= 8 ? Math.min(stop, at + length) : stop, zero = be16(b, at + 6) === 0 && p.ip.version === 4
  const sum = p.inner ? { stored: be16(b, at + 6), state: 'unchecked', why: 'only the start of the packet is quoted' } : zero ? { stored: 0, state: 'absent', why: 'the sender did not calculate one' } : check(p, b, at, end, at + 6, pseudoSum(p, b, 17, length))
  p.udp = push(p, 'udp', at, at + 8, { sport: be16(b, at), dport: be16(b, at + 2), length, sum, len: Math.max(0, end - at - 8), dataAt: at + 8, dataEnd: Math.min(end, p.stop) })
  p.protocol = 'UDP'
  p.info = `${p.udp.sport} → ${p.udp.dport} Len=${p.udp.len}`
  if (sum.state === 'bad') p.notes.push('UDP checksum incorrect')
  if (length < 8 && length) p.notes.push(`UDP length ${length} is impossible`)
}
function tcp(p, b, at, stop) {
  need(b, at, 4, 'TCP header')
  const sport = be16(b, at), dport = be16(b, at + 2)
  p.protocol = 'TCP'; p.info = `${sport} → ${dport}`
  if (p.inner && p.stop - at < 20) { push(p, 'tcp', at, p.stop, { sport, dport, partial: true, seq: p.stop - at >= 8 ? be32(b, at + 4) : null }); return }
  need(b, at, 20, 'TCP header')
  const head = (b[at + 12] >> 4) * 4, flags = be16(b, at + 12) & 0x1ff
  if (head < 20) throw new FormatError(`The TCP header length (${head}) is smaller than 20`)
  need(b, at, head, 'TCP header')
  const layer = push(p, 'tcp', at, at + head, { sport, dport, seq: be32(b, at + 4), ack: be32(b, at + 8), flags, window: be16(b, at + 14), urgent: be16(b, at + 18), options: [], len: Math.max(0, stop - at - head), dataAt: at + head, dataEnd: p.stop, sum: null })
  for (let o = at + 20; o < at + head;) {
    const kind = b[o], size = kind < 2 ? 1 : o + 1 < at + head ? b[o + 1] : 0
    if (size === 0 || o + size > at + head || (kind >= 2 && size < 2)) { p.notes.push('TCP options are damaged'); break }
    layer.options.push({ kind, at: o, size })
    if (kind === 2 && size === 4) layer.mss = be16(b, o + 2)
    else if (kind === 3 && size === 3) layer.scale = b[o + 2]
    else if (kind === 4) layer.sackOk = true
    else if (kind === 5) layer.sacks = Array.from({ length: (size - 2) >> 3 }, (_, i) => [be32(b, o + 2 + i * 8), be32(b, o + 6 + i * 8)])
    else if (kind === 8 && size === 10) layer.stamps = [be32(b, o + 2), be32(b, o + 6)]
    if (kind === 0) break
    o += size
  }
  if (p.inner) { layer.sum = { stored: be16(b, at + 16), state: 'unchecked', why: 'only the start of the packet is quoted' }; return }
  p.tcp = layer
  layer.sum = check(p, b, at, stop, at + 16, pseudoSum(p, b, 6, stop - at))
  if (layer.sum.state === 'bad') p.notes.push('TCP checksum incorrect')
}

const blank = frame => ({ frame, number: frame.number, layers: [], src: '', dst: '', protocol: '', info: '', notes: [], ip: null, tcp: null, udp: null, icmp: null, stop: frame.data.length, cutAt: frame.data.length < frame.length ? frame.data.length : Infinity })

/**
 * Headers of one frame: `{ number, layers, src, dst, protocol, info, notes, ip, tcp, udp, icmp }`. A frame that cannot be read
 * further keeps the layers read so far; `problem` says why.
 */
export function decode(frame) {
  const p = blank(frame), link = LINKS[frame.linktype]
  if (!link) { p.protocol = `Link type ${frame.linktype}`; p.info = 'This link type is not decoded'; push(p, 'data', 0, frame.data.length, {}); return p }
  try { link(p, frame.data, 0, frame.data.length) } catch (error) {
    if (!(error instanceof FormatError)) throw error
    p.problem = p.cutAt < Infinity ? 'Packet size limited during capture' : 'Malformed Packet'
    p.notes.push(p.cutAt < Infinity ? 'The captured part of the frame ends inside a header' : error.message)
    p.info = `${p.info}[${p.problem}]`; p.protocol ||= link === ethernet ? 'Ethernet' : 'Unknown'
    p.tcp = null; p.udp = null
  }
  return p
}

// -- protocol tree ------------------------------------------------------------------------------
const yes = value => value ? 'Set' : 'Not set'
const dscp = value => value === 46 ? 'EF PHB' : value % 8 === 0 ? `CS${value / 8}` : value >= 10 && value <= 38 && value % 2 === 0 ? `AF${value >> 3}${(value & 7) >> 1}` : 'Unknown'
const ECN = ['Not-ECT', 'ECT(1)', 'ECT(0)', 'CE']
const sumField = (node, prefix, label, sum, at) => {
  const field = node.add(`${prefix}.checksum`, label, checkText(sum), at, 2)
  if (sum.expected !== undefined) field.add(prefix.startsWith('icmp') ? '' : `${prefix}.checksum_calculated`, 'Calculated Checksum', hex16(sum.expected), at, 2)
  node.add(`${prefix}.checksum.status`, prefix === 'ip' ? 'Header checksum status' : 'Checksum Status', STATUS[sum.state], at, 0)
}
function macField(node, name, label, value, b, at) {
  const field = node.add(name, label, value, at, 6)
  field.add(`${name}.lg`, 'LG bit', b[at] & 2 ? 'Locally administered address (this is NOT the factory default)' : 'Globally unique address (factory default)', at, 3)
  field.add(`${name}.ig`, 'IG bit', b[at] & 1 ? 'Group address (multicast/broadcast)' : 'Individual address (unicast)', at, 3)
}

const TITLES = {
  eth: l => `Ethernet II, Src: ${l.src}, Dst: ${l.dst}`, vlan: l => `802.1Q Virtual LAN, PRI: ${l.priority}, DEI: ${l.dei}, ID: ${l.id}`, null: () => 'Null/Loopback', sll: l => `Linux cooked capture v${l.second ? 2 : 1}`,
  arp: l => `Address Resolution Protocol (${named(ARP_CODES, l.opcode)})`, ip: l => `Internet Protocol Version 4, Src: ${l.src}, Dst: ${l.dst}`, ipv6: l => `Internet Protocol Version 6, Src: ${l.src}, Dst: ${l.dst}`, ip6ext: l => EXTENSIONS[l.type],
  icmp: () => 'Internet Control Message Protocol', icmpv6: () => 'Internet Control Message Protocol v6', udp: l => `User Datagram Protocol, Src Port: ${l.sport}, Dst Port: ${l.dport}`,
  tcp: l => `Transmission Control Protocol, Src Port: ${l.sport}, Dst Port: ${l.dport}${l.view ? `, Seq: ${l.view.seq}${l.flags & FLAG.ACK ? `, Ack: ${l.view.ack}` : ''}, Len: ${l.len}` : ''}`,
  data: l => `Data (${l.end - l.at} bytes)`,
}
export const layerTitle = layer => `${TITLES[layer.kind](layer)}${layer.quoted ? ' (quoted from the earlier packet)' : ''}`
export const layerName = layer => layer.kind === 'ip6ext' ? EXTENSION_FIELDS[layer.type] ?? '' : layer.kind

const DESCRIBE = {
  eth(n, l, b) {
    macField(n, 'eth.dst', 'Destination', l.dst, b, l.at); macField(n, 'eth.src', 'Source', l.src, b, l.at + 6)
    n.add(l.type >= 1536 ? 'eth.type' : 'eth.len', l.type >= 1536 ? 'Type' : 'Length', l.type >= 1536 ? `${named(ETHER_TYPES, l.type)} (${hex16(l.type)})` : l.type, l.at + 12, 2)
  },
  vlan(n, l) {
    n.add('vlan.priority', 'Priority', l.priority, l.at, 2); n.add('vlan.dei', 'DEI', l.dei ? 'Eligible' : 'Ineligible', l.at, 2); n.add('vlan.id', 'ID', l.id, l.at, 2)
    n.add('vlan.etype', 'Type', `${named(ETHER_TYPES, l.type)} (${hex16(l.type)})`, l.at + 2, 2)
  },
  null: (n, l) => n.add('null.family', 'Family', `${FAMILIES[l.family] === 0x0800 ? 'IP' : FAMILIES[l.family] ? 'IPv6' : 'Unknown'} (${l.family})`, l.at, 4),
  sll(n, l, b) {
    n.add('sll.pkttype', 'Packet type', `${COOKED[l.packet] ?? 'Unknown'} (${l.packet})`, l.second ? l.at + 10 : l.at, l.second ? 1 : 2)
    n.add('sll.hatype', 'Link-layer address type', l.hardware, l.second ? l.at + 8 : l.at + 2, 2)
    n.add('sll.halen', 'Link-layer address length', l.size, l.second ? l.at + 11 : l.at + 4, l.second ? 1 : 2)
    if (l.size) n.add(l.size === 6 ? 'sll.src.eth' : 'sll.src.other', 'Source', hex(slice(b, l.address, l.size), ':'), l.address, l.size)
    if (l.second) n.add('sll.ifindex', 'Interface index', l.index, l.at + 4, 4)
    n.add('sll.etype', 'Protocol', `${named(ETHER_TYPES, l.type)} (${hex16(l.type)})`, l.second ? l.at : l.at + 14, 2)
  },
  arp(n, l) {
    const { at } = l
    n.add('arp.hw.type', 'Hardware type', l.hardware === 1 ? 'Ethernet (1)' : l.hardware, at, 2); n.add('arp.proto.type', 'Protocol type', `${named(ETHER_TYPES, l.protocol)} (${hex16(l.protocol)})`, at + 2, 2)
    n.add('arp.hw.size', 'Hardware size', l.hl, at + 4, 1); n.add('arp.proto.size', 'Protocol size', l.pl, at + 5, 1); n.add('arp.opcode', 'Opcode', `${named(ARP_CODES, l.opcode)} (${l.opcode})`, at + 6, 2)
    if (!l.senderMac) return
    n.add('arp.src.hw_mac', 'Sender MAC address', l.senderMac, at + 8, 6); n.add('arp.src.proto_ipv4', 'Sender IP address', l.senderIp, at + 14, 4)
    n.add('arp.dst.hw_mac', 'Target MAC address', l.targetMac, at + 18, 6); n.add('arp.dst.proto_ipv4', 'Target IP address', l.targetIp, at + 24, 4)
  },
  ip(n, l, b) {
    const { at } = l, head = l.end - at
    n.add('ip.version', 'Version', 4, at, 1); n.add('ip.hdr_len', 'Header Length', `${head} bytes (${head / 4})`, at, 1)
    n.add('ip.dsfield', 'Differentiated Services Field', `${hex8(l.tos)} (DSCP: ${dscp(l.tos >> 2)}, ECN: ${ECN[l.tos & 3]})`, at + 1, 1)
    n.add('ip.len', 'Total Length', l.total, at + 2, 2); n.add('ip.id', 'Identification', `${hex16(l.id)} (${l.id})`, at + 4, 2)
    const flags = n.add('ip.flags', 'Flags', `0x${l.flags.toString(16)}${l.flags & 2 ? ", Don't fragment" : ''}${l.flags & 1 ? ', More fragments' : ''}`, at + 6, 1)
    flags.add('ip.flags.rb', 'Reserved bit', yes(l.flags & 4), at + 6, 1); flags.add('ip.flags.df', "Don't fragment", yes(l.flags & 2), at + 6, 1); flags.add('ip.flags.mf', 'More fragments', yes(l.flags & 1), at + 6, 1)
    n.add('ip.frag_offset', 'Fragment Offset', l.fragment, at + 6, 2); n.add('ip.ttl', 'Time to Live', l.ttl, at + 8, 1); n.add('ip.proto', 'Protocol', `${named(IP_PROTOCOLS, l.protocol)} (${l.protocol})`, at + 9, 1)
    sumField(n, 'ip', 'Header Checksum', l.sum, at + 10)
    n.add('ip.src', 'Source Address', l.src, at + 12, 4); n.add('ip.dst', 'Destination Address', l.dst, at + 16, 4)
    if (head > 20) n.add('', 'Options', hex(slice(b, at + 20, head - 20)), at + 20, head - 20)
  },
  ipv6(n, l) {
    const { at } = l
    n.add('ipv6.version', 'Version', 6, at, 1); n.add('ipv6.tclass', 'Traffic Class', `${hex8(l.tclass)} (DSCP: ${dscp(l.tclass >> 2)}, ECN: ${ECN[l.tclass & 3]})`, at, 4); n.add('ipv6.flow', 'Flow Label', `0x${l.flow.toString(16).padStart(5, '0')}`, at + 1, 3)
    n.add('ipv6.plen', 'Payload Length', l.plen, at + 4, 2); n.add('ipv6.nxt', 'Next Header', `${named(IP_PROTOCOLS, l.next)} (${l.next})`, at + 6, 1); n.add('ipv6.hlim', 'Hop Limit', l.ttl, at + 7, 1)
    n.add('ipv6.src', 'Source Address', l.src, at + 8, 16); n.add('ipv6.dst', 'Destination Address', l.dst, at + 24, 16)
  },
  ip6ext(n, l) { const name = EXTENSION_FIELDS[l.type]; n.add(name ? `${name}.nxt` : '', 'Next Header', `${named(IP_PROTOCOLS, l.next)} (${l.next})`, l.at, 1); n.add(name && l.type !== 44 ? `${name}.len_oct` : '', 'Length', `${l.end - l.at} bytes`, l.at + 1, 1) },
  icmp(n, l, b) {
    const { at } = l
    n.add('icmp.type', 'Type', `${named(ICMP_TYPES, l.type)} (${l.type})`, at, 1); n.add('icmp.code', 'Code', icmpCode(l) ? `${l.code} (${icmpCode(l)})` : l.code, at + 1, 1); sumField(n, 'icmp', 'Checksum', l.sum, at + 2)
    if (!l.echo) return
    n.add('icmp.ident', 'Identifier (BE)', `${l.ident} (${hex16(l.ident)})`, at + 4, 2); n.add('icmp.seq', 'Sequence Number (BE)', `${l.seq} (${hex16(l.seq)})`, at + 6, 2)
    dataField(n, b, l.dataAt, l.end)
  },
  icmpv6(n, l, b) {
    const { at } = l
    n.add('icmpv6.type', 'Type', `${named(ICMP6_TYPES, l.type)} (${l.type})`, at, 1); n.add('icmpv6.code', 'Code', icmpCode(l) ? `${l.code} (${icmpCode(l)})` : l.code, at + 1, 1); sumField(n, 'icmpv6', 'Checksum', l.sum, at + 2)
    if (l.echo) { n.add('icmpv6.echo.identifier', 'Identifier', hex16(l.ident), at + 4, 2); n.add('icmpv6.echo.sequence_number', 'Sequence', l.seq, at + 6, 2); dataField(n, b, l.dataAt, l.end) }
    if (l.target) n.add(l.type === 135 ? 'icmpv6.nd.ns.target_address' : 'icmpv6.nd.na.target_address', 'Target Address', l.target, at + 8, 16)
    if (l.mac) n.add('icmpv6.opt.linkaddr', 'Link-layer address', l.mac, l.macAt, 6)
  },
  udp(n, l) {
    n.add('udp.srcport', 'Source Port', l.sport, l.at, 2); n.add('udp.dstport', 'Destination Port', l.dport, l.at + 2, 2); n.add('udp.length', 'Length', l.length, l.at + 4, 2); sumField(n, 'udp', 'Checksum', l.sum, l.at + 6)
    if (l.stream !== undefined) n.add('udp.stream', 'Stream index', l.stream, l.end, 0)
    if (l.dataEnd > l.dataAt && !l.quoted) n.add('udp.payload', 'UDP payload', `${l.dataEnd - l.dataAt} bytes`, l.dataAt, l.dataEnd - l.dataAt)
  },
  tcp(n, l, b) {
    const { at, view } = l
    n.add('tcp.srcport', 'Source Port', l.sport, at, 2); n.add('tcp.dstport', 'Destination Port', l.dport, at + 2, 2)
    if (l.partial) { if (l.seq !== null) n.add('tcp.seq_raw', 'Sequence Number (raw)', l.seq, at + 4, 4); return }
    if (view) { n.add('tcp.stream', 'Stream index', view.stream, at, 0); n.add('tcp.len', 'TCP Segment Len', l.len, at, 0); n.add('tcp.seq', 'Sequence Number', `${view.seq} (relative sequence number)`, at + 4, 4) }
    n.add('tcp.seq_raw', 'Sequence Number (raw)', l.seq, at + 4, 4)
    if (view) { n.add('tcp.nxtseq', 'Next Sequence Number', `${view.next} (relative sequence number)`, at, 0); n.add('tcp.ack', 'Acknowledgment Number', view.ack === null ? 0 : `${view.ack} (relative ack number)`, at + 8, 4) }
    n.add('tcp.ack_raw', 'Acknowledgment number (raw)', l.ack, at + 8, 4); n.add('tcp.hdr_len', 'Header Length', `${l.end - at} bytes (${(l.end - at) / 4})`, at + 12, 1)
    const flags = n.add('tcp.flags', 'Flags', `0x${l.flags.toString(16).padStart(3, '0')} (${flagText(l.flags) || 'None'})`, at + 12, 2)
    for (const [bit, name, label] of [[7, 'cwr', 'Congestion Window Reduced'], [6, 'ece', 'ECN-Echo'], [5, 'urg', 'Urgent'], [4, 'ack', 'Acknowledgment'], [3, 'push', 'Push'], [2, 'reset', 'Reset'], [1, 'syn', 'Syn'], [0, 'fin', 'Fin']]) flags.add(`tcp.flags.${name}`, label, yes(l.flags & (1 << bit)), at + 13, 1)
    n.add('tcp.window_size_value', 'Window', l.window, at + 14, 2)
    if (view) { n.add('tcp.window_size', 'Calculated window size', view.window, at + 14, 2); if (view.scaling && !(l.flags & FLAG.SYN)) n.add('tcp.window_size_scalefactor', 'Window size scaling factor', view.scaling, at + 14, 2) }
    sumField(n, 'tcp', 'Checksum', l.sum, at + 16); n.add('tcp.urgent_pointer', 'Urgent Pointer', l.urgent, at + 18, 2)
    if (l.options.length) {
      const all = n.add('tcp.options', 'Options', `(${l.end - at - 20} bytes), ${l.options.map(option => OPTION_NAMES[option.kind] ?? `Unknown (${option.kind})`).join(', ')}`, at + 20, l.end - at - 20)
      for (const { kind, at: o, size } of l.options) {
        const field = all.add(kind === 2 ? 'tcp.options.mss' : kind === 3 ? 'tcp.options.wscale' : kind === 4 ? 'tcp.options.sack_perm' : kind === 5 ? 'tcp.options.sack' : kind === 8 ? 'tcp.options.timestamp' : kind === 1 ? 'tcp.options.nop' : '', `TCP Option - ${OPTION_NAMES[kind] ?? `Unknown (${kind})`}${kind === 5 ? (view?.sacks ?? []).map(([left, right]) => ` ${left}-${right}`).join('') : ''}`, optionValue(kind, size, b, o), o, size)
        if (kind === 2 && size === 4) field.add('tcp.options.mss_val', 'MSS Value', be16(b, o + 2), o + 2, 2)
        if (kind === 3 && size === 3) { field.add('tcp.options.wscale.shift', 'Shift count', b[o + 2], o + 2, 1); field.add('tcp.options.wscale.multiplier', 'Multiplier', 2 ** Math.min(b[o + 2], 14), o + 2, 1) }
        if (kind === 8 && size === 10) { field.add('tcp.options.timestamp.tsval', 'Timestamp value', be32(b, o + 2), o + 2, 4); field.add('tcp.options.timestamp.tsecr', 'Timestamp echo reply', be32(b, o + 6), o + 6, 4) }
        if (kind === 5) for (let i = 0; i < (size - 2) >> 3; i++) { field.add('tcp.options.sack_le', 'left edge', view?.sacks?.[i]?.[0] ?? be32(b, o + 2 + i * 8), o + 2 + i * 8, 4); field.add('tcp.options.sack_re', 'right edge', view?.sacks?.[i]?.[1] ?? be32(b, o + 6 + i * 8), o + 6 + i * 8, 4) }
      }
    }
    if (view?.labels.length) n.add('tcp.analysis.flags', 'TCP Analysis', view.labels.map(label => label.text).join(', '), at, 0)
    if (l.dataEnd > l.dataAt) n.add('tcp.payload', 'TCP payload', `${l.dataEnd - l.dataAt} bytes`, l.dataAt, l.dataEnd - l.dataAt)
  },
  data: (n, l, b) => dataField(n, b, l.at, l.end),
}
function optionValue(kind, size, b, o) {
  if (kind === 2 && size === 4) return `${be16(b, o + 2)} bytes`
  if (kind === 3 && size === 3) return `${b[o + 2]} (multiply by ${2 ** Math.min(b[o + 2], 14)})`
  return kind === 8 && size === 10 ? `TSval ${be32(b, o + 2)}, TSecr ${be32(b, o + 6)}` : ''
}
function dataField(n, b, at, stop) { if (stop > at) n.add('data.data', 'Data', `${hex(b.subarray(at, Math.min(stop, at + 32)))}${stop - at > 32 ? '…' : ''}`, at, stop - at) }

export function describe(node, layer, b) { DESCRIBE[layer.kind](node, layer, b); return node }
/** Bytes after the last header or payload byte: padding of short Ethernet frames, or data that IP does not account for. */
export function trailer(p) {
  const { data } = p.frame, last = p.layers.at(-1)
  if (p.problem || !p.layers.length || p.layers[0].kind !== 'eth' || last.kind === 'data' && !p.ip) return null
  return p.stop < data.length ? { at: p.stop, size: data.length - p.stop, zero: isZero(data.subarray(p.stop)) } : null
}

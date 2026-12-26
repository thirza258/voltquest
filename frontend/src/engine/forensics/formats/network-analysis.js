/**
 * A whole capture: frames, streams and the application messages inside them. A message that spans frames belongs to the
 * frame that completes it, as in Wireshark, so "frame 52" means the same thing in both tools.
 */
import { FormatError, be16 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { readCapture } from './network-capture.js'
import { dnsInfo, dhcpInfo, parseDhcp, parseDns } from './network-dns.js'
import { bodyOf, httpInfo, parseHttp } from './network-http.js'
import { decode } from './network-packet.js'
import { parseSmtp } from './network-smtp.js'
import { trackStreams } from './network-streams.js'
import { parseTls, recordNames } from './network-tls.js'
import { LIMITS } from '../limits.js'

const DNS_PORTS = { 53: 'DNS', 5353: 'MDNS', 5355: 'LLMNR' }
const attempt = read => { try { return read() } catch (error) { if (error instanceof FormatError) return null; throw error } }

/** Adds a message to the frame that completes it and marks the other frames that carry a part of it. */
function place(stream, item) {
  const { packet, way, from, to } = item, side = stream.sides[way]
  if (!packet) return
  packet.items.push({ ...item, stream });
  (side.placed ??= []).push({ from, to, packet })
  for (let i = side.find(from); i < side.pieces.length && side.pieces[i].at < to; i++) { const part = side.pieces[i].packet; if (part !== packet) { part.partOf ??= packet.number; part.partial ??= Boolean(item.partial) } }
}
/** A repeated segment brings no new bytes, but it still belongs to the message that was not complete when it arrived. */
function repeats(side) {
  if (!side.placed) return
  side.placed.sort((a, b) => a.from - b.from)
  for (const { packet, at, fresh, data } of side.segments) {
    if (fresh === undefined || fresh === data.length) continue
    const from = at - side.origin, { placed } = side
    let low = 0, high = placed.length
    while (low < high) { const mid = (low + high) >> 1; if (placed[mid].to <= from) low = mid + 1; else high = mid }
    if (placed[low]?.from <= from && placed[low].packet.number > packet.number) packet.partOf ??= placed[low].packet.number
  }
}

function datagrams(net) {
  for (const p of net.packets) {
    if (!p.udp || p.problem || p.fragment) continue
    const { sport, dport, dataAt, dataEnd } = p.udp, b = p.frame.data, service = DNS_PORTS[dport] ?? DNS_PORTS[sport]
    if (service) {
      const message = attempt(() => parseDns(b, dataAt, dataEnd))
      if (message) { p.items.push({ kind: 'dns', layer: 'dns', protocol: service, message, shift: 0, info: dnsInfo(message) }); net.dns.messages.push({ packet: p, stream: p.stream, message }) }
    } else if ([67, 68].includes(dport) && [67, 68].includes(sport)) {
      const message = attempt(() => parseDhcp(b, dataAt, dataEnd))
      if (message) { p.items.push({ kind: 'dhcp', layer: 'dhcp', protocol: 'DHCP', message, info: dhcpInfo(message) }); net.dhcp.push({ packet: p, message }) }
    }
  }
}

/** DNS over TCP puts a two-byte length in front of each message. */
function dnsStream(net, stream) {
  if (!stream.sides.some(side => side.port === 53)) return false
  let found = 0
  stream.sides.forEach((side, way) => {
    for (let at = 0; at + 14 <= side.data.length;) {
      const size = be16(side.data, at), end = at + 2 + size
      if (end > side.data.length || side.missing(at, end)) { if (side.missing(at, side.data.length)) stream.notes.push('A part of this DNS session is not in the capture. Messages after the gap are not listed'); break }
      const message = attempt(() => parseDns(side.data, at + 2, end)), packet = side.completed(at, end)
      if (!message) break
      place(stream, { kind: 'dns', layer: 'dns', protocol: 'DNS', way, from: at, to: end, packet, message, info: dnsInfo(message) })
      net.dns.messages.push({ packet, stream, message }); found++; at = end
    }
  })
  return found > 0
}
function tlsStream(net, stream) {
  const session = parseTls(stream)
  if (!session) return false
  for (const record of session.records) {
    const side = stream.sides[record.way]
    if (!record.missing) place(stream, { kind: 'tls', layer: 'tls', protocol: session.label, way: record.way, from: record.from, to: record.to, packet: side.completed(record.from, record.to), record, session, info: recordNames(record, side.data).join(', ') })
  }
  net.tls.push(session)
  return true
}
function httpStream(net, stream) {
  const http = parseHttp(stream)
  if (!http) return false
  for (const message of [...http.requests, ...http.responses]) place(stream, { kind: 'http', layer: 'http', protocol: 'HTTP', way: message.way, from: message.from, to: Math.max(message.from + 1, message.to), packet: message.last ?? message.first, partial: !message.body.complete, message, info: httpInfo(message) })
  net.http.push({ stream, ...http })
  return true
}
function smtpStream(net, stream) {
  const smtp = parseSmtp(stream)
  if (!smtp) return false
  for (const item of smtp.items) place(stream, { kind: 'smtp', layer: 'smtp', protocol: item.kind === 'mail' ? 'SMTP/IMF' : 'SMTP', way: item.way, from: item.from, to: item.to, packet: item.packet, partial: item.complete === false, item, info: item.info })
  net.mails.push(...smtp.mails.map(mail => ({ stream, mail })))
  if (smtp.lost) stream.notes.push('A part of this mail session is not in the capture. Commands, replies and mails near the gap may not be listed')
  if (smtp.tls) stream.notes.push('The mail session switches to TLS after STARTTLS. What follows is encrypted and is not decoded')
  return true
}

/** Requests and answers with the same transaction id in one stream. A repeated question keeps its first answer. */
function pairDns(messages) {
  const open = new Map(), exchanges = []
  for (const { packet, stream, message } of messages) {
    const key = `${stream.id} ${message.id}`
    if (!message.response) { const exchange = { query: packet, reply: null, stream, question: message.questions[0] ?? null, message, answer: null }; exchanges.push(exchange); open.set(key, exchange); continue }
    const exchange = open.get(key)
    if (exchange && !exchange.reply && exchange.question?.name.toLowerCase() === message.questions[0]?.name.toLowerCase()) Object.assign(exchange, { reply: packet, answer: message })
    else exchanges.push({ query: null, reply: packet, stream, question: message.questions[0] ?? null, message: null, answer: message })
  }
  return exchanges
}
function pairEcho(packets) {
  const open = new Map()
  for (const p of packets) {
    if (!p.icmp?.echo) continue
    const { kind, type, ident, seq } = p.icmp, request = type === 8 || type === 128, key = `${kind} ${request ? `${p.src} ${p.dst}` : `${p.dst} ${p.src}`} ${ident} ${seq}`
    if (request) { open.set(key, p); p.info += ' (no response found!)' } else if (open.has(key)) {
      const asked = open.get(key)
      asked.info = asked.info.replace('(no response found!)', `(reply in ${p.number})`); p.info += ` (request in ${asked.number})`
      open.delete(key)
    }
  }
}

function read(bytes) {
  const capture = readCapture(bytes), { frames } = capture, timed = frames.filter(frame => frame.ns !== null), first = timed[0]?.ns ?? 0n
  const packets = frames.map(frame => Object.assign(decode(frame), { items: [], time: frame.ns === null ? 0 : Number(frame.ns - first), stream: null, way: 0 }))
  const net = { capture, packets, streams: trackStreams(packets), dns: { messages: [], exchanges: [] }, dhcp: [], http: [], tls: [], mails: [], budget: { left: LIMITS.inflatedBytes } }
  datagrams(net)
  for (const stream of net.streams.tcp) for (const [name, attach] of [['SMTP', smtpStream], ['TLS', tlsStream], ['HTTP', httpStream], ['DNS', dnsStream]]) if (attach(net, stream)) { stream.protocol = name; break }
  for (const stream of net.streams.tcp) stream.sides.forEach(repeats)
  for (const stream of net.streams.udp) stream.protocol = stream.packets.find(p => p.items.length)?.items[0].protocol ?? ''
  net.dns.messages.sort((a, b) => a.packet.number - b.packet.number)
  net.dns.exchanges = pairDns(net.dns.messages)
  pairEcho(packets)
  for (const p of packets) {
    if (p.items.length) {
      const prefix = p.tcp?.view.labels.map(label => label.text).reverse().join(' ') ?? ''
      p.items.sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
      p.protocol = p.items.at(-1).protocol
      p.info = `${prefix ? `${prefix} ` : ''}${p.items.map(item => item.info).join(', ')}`
    } else if (p.partOf) p.info += p.partial ? ` [part of the incomplete message in ${p.partOf}]` : ` [TCP PDU reassembled in ${p.partOf}]`
  }
  return net
}

/** Decoded body of an HTTP message, worked out once. */
export function entityOf(net, message) { return message.entity ??= bodyOf(message, net.budget) }

/**
 * The analysis of these bytes. Paging through a table asks for the same capture again and again, so the last result per byte
 * array is kept. The integrity exercises change a working copy in place, which is why the CRC-32 is compared every time.
 */
const known = new WeakMap()
export function analyse(bytes) {
  const sum = crc32(bytes), hit = known.get(bytes)
  if (hit?.sum === sum) return hit.net
  const net = read(bytes)
  known.set(bytes, { sum, net })
  return net
}

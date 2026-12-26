/** Operations behind the Packets tab. Times go through the same clock setting as every other view. */
import { FormatError, hexRows, latin1 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { recordRef } from '../refs.js'
import { toUtc } from '../time.js'
import { openContainer } from '../vfs.js'
import { entityOf } from './network-analysis.js'
import { RCODES, typeName } from './network-dns.js'
import { contentType, fullUri, header, noteOf } from './network-http.js'
import { conversation, findStream } from './network-streams.js'
import { VERSIONS, suiteName } from './network-tls.js'
import { frameTree } from './network-tree.js'

const endpoint = side => side.ip.includes(':') ? `[${side.ip}]:${side.port}` : `${side.ip}:${side.port}`
const page = (rows, { offset = 0, limit = LIMITS.rows } = {}) => rows.slice(offset, offset + Math.min(limit, LIMITS.rows))
const ms = ns => Math.round(ns / 1000) / 1000

function context(state, args) {
  const container = openContainer(state.vfs, args.ref), net = container?.extra.net
  if (!net) throw new FormatError(`${args.ref} is not a packet capture`)
  const when = p => { const utc = toUtc(p?.frame.stamp ?? null, args.clock ?? {}); return { utc: utc?.iso ?? null, ms: utc?.ms ?? null, raw: p?.frame.stamp?.raw ?? '' } }
  return { container, net, when, at: p => p ? recordRef(container.ref, `frame/${p.number}`) : null, number: p => p?.number ?? null }
}

function frame(state, args) {
  const { net, when, at } = context(state, args), number = Number(args.frame ?? /#frame\/(\d+)$/.exec(args.record ?? '')?.[1]), p = net.packets[number - 1]
  if (!p) throw new FormatError(`Frame ${args.frame ?? args.record} does not exist. This capture has ${net.packets.length} frames`)
  return {
    number, ref: at(p), ...when(p), stamp: p.frame.stamp, offset: p.frame.offset, length: p.frame.length, captured: p.frame.captured, comment: p.frame.comment, src: p.src, dst: p.dst, protocol: p.protocol, info: p.info,
    stream: p.stream?.id ?? null, notes: p.notes, total: net.packets.length, ...frameTree(net, p),
  }
}

/** One conversation in reading order. `offset` and `limit` page through the items; text and hex stay within 64 KB per page. */
function stream(state, args) {
  const { container, net, when, at } = context(state, args), found = findStream(net.streams, args.stream)
  if (!found) throw new FormatError(`${args.stream} does not exist in this capture`)
  const items = conversation(found), offset = Math.max(0, args.offset ?? 0), segments = []
  let left = LIMITS.sliceBytes, index = offset
  for (; index < items.length && segments.length < (args.limit ?? 200) && left > 0; index++) {
    const item = items[index], way = item.way === found.client ? 'client' : 'server', base = { index, way, kind: item.kind, frame: item.packet.number, ref: at(item.packet), lastFrame: item.last.number, frames: item.frames, offset: item.at, ...when(item.packet) }
    if (item.kind !== 'data') { segments.push({ ...base, size: item.size, differs: Boolean(item.differs), keepAlive: Boolean(item.keep) }); continue }
    const parts = item.parts ?? [item.data], size = parts.reduce((sum, part) => sum + part.length, 0), data = new Uint8Array(Math.min(size, left))
    let o = 0
    for (const part of parts) { if (o >= data.length) break; const piece = part.subarray(0, data.length - o); data.set(piece, o); o += piece.length }
    left -= data.length
    segments.push({ ...base, size, cut: size - data.length, text: readable(data), rows: hexRows(data, item.at ?? 0) })
  }
  const directions = [found.clientSide, found.serverSide].map((side, i) => ({
    way: i ? 'server' : 'client', endpoint: endpoint(side), frames: side.frames, bytes: side.dataBytes, missing: side.holes.reduce((sum, [a, b]) => sum + b - a, 0), repeated: side.repeated, notes: side.notes,
    path: container.extra.paths.has(side) ? `${container.ref}:${container.extra.paths.get(side)}` : null,
  }))
  return { stream: found.id, protocol: found.protocol || found.kind.toUpperCase(), client: endpoint(found.clientSide), server: endpoint(found.serverSide), assumed: found.assumed, start: when(found.start), duration: ms(found.end.time - found.start.time), frames: found.packets.length, state: stateOf(found), notes: found.notes, directions, total: items.length, next: index < items.length ? index : null, segments }
}
const utf8 = new TextDecoder('utf-8', { fatal: true })
/** Text as it was sent when the bytes are valid UTF-8, otherwise one character per byte. Control characters become dots. */
function readable(data) {
  let value
  try { value = utf8.decode(data) } catch { value = latin1(data) }
  return value.replace(/[^\t\r\n\x20-\x7e\u00a0-\uffff]/g, '.')
}

/** What the capture shows of a TCP connection: how it began, whether data passed, and how it ended. The words are joined by a comma. */
function stateOf(found) {
  if (found.kind !== 'tcp') return ''
  const flags = found.packets.map(p => p.tcp.flags), has = (set, clear = 0) => flags.some(value => (value & set) === set && !(value & clear)), data = found.sides.some(side => side.dataBytes)
  const talk = has(16, 6) // an ACK that is neither SYN nor RST: both sides had completed the handshake
  if (has(2, 16) && !has(18) && !talk) return found.packets.some(p => p.tcp.flags & 4 && p.tcp.view.side !== found.client) ? 'refused' : 'no answer to the opening SYN'
  const open = has(2, 16) ? has(18) ? talk ? 'handshake captured' : 'handshake not completed' : 'SYN-ACK not captured' : has(18) ? 'opening SYN not captured' : 'started before the capture'
  return [open, data ? 'data' : 'no data', has(4) ? 'reset' : has(1) ? 'closed' : 'not closed in the capture'].join(', ')
}

function conversations(state, args) {
  const { net, when } = context(state, args), pairs = new Map()
  for (const p of net.packets) {
    if (!p.ip) continue
    const key = p.src < p.dst ? `${p.src} ${p.dst}` : `${p.dst} ${p.src}`, pair = pairs.get(key) ?? { id: `${p.src} ↔ ${p.dst}`, a: p.src, b: p.dst, packets: 0, bytes: 0, packetsAB: 0, bytesAB: 0, packetsBA: 0, bytesBA: 0, first: p, last: p }, way = p.src === pair.a ? 'AB' : 'BA'
    pair.packets++; pair.bytes += p.frame.length; pair[`packets${way}`]++; pair[`bytes${way}`] += p.frame.length; pair.last = p
    pairs.set(key, pair)
  }
  const ip = [...pairs.values()].map(({ first, last, ...pair }) => ({ ...pair, ...when(first), start: ms(first.time), duration: ms(last.time - first.time) }))
  const streams = kind => net.streams[kind].map(item => { const { clientSide: a, serverSide: b } = item; return { id: item.id, client: endpoint(a), server: endpoint(b), protocol: item.protocol, packets: item.packets.length, bytes: a.bytes + b.bytes, packetsAB: a.frames, bytesAB: a.bytes, packetsBA: b.frames, bytesBA: b.bytes, dataAB: a.dataBytes, dataBA: b.dataBytes, ...when(item.start), start: ms(item.start.time), duration: ms(item.end.time - item.start.time), state: stateOf(item), assumed: item.assumed } })
  const tcp = streams('tcp'), udp = streams('udp')
  return { ip: page(ip, args), tcp: page(tcp, args), udp: page(udp, args), totals: { ip: ip.length, tcp: tcp.length, udp: udp.length } }
}

const LAYER_TITLES = { eth: 'Ethernet', vlan: '802.1Q VLAN', null: 'Loopback', sll: 'Linux cooked capture', arp: 'ARP', ip: 'IPv4', ipv6: 'IPv6', icmp: 'ICMP', icmpv6: 'ICMPv6', udp: 'UDP', tcp: 'TCP', dns: 'DNS', dhcp: 'DHCP', http: 'HTTP', tls: 'TLS', smtp: 'SMTP', data: 'Data without a decoder' }
/** Frames per protocol path. A frame counts once on every level, so the levels below never add up to more than their parent. */
function hierarchy(state, args) {
  const { net } = context(state, args), rows = new Map(), total = net.packets.reduce((sum, p) => sum + p.frame.length, 0)
  for (const p of net.packets) {
    const bare = !p.items.length && !p.partOf && (p.udp?.len > 0 || (p.tcp?.len > 0 && !p.stream.protocol))
    const names = [...p.layers.filter(layer => !layer.quoted && layer.kind !== 'ip6ext').map(layer => layer.kind), ...new Set(p.items.map(item => item.layer)), ...(bare ? ['data'] : [])]
    names.reduce((path, name) => { const id = path ? `${path}.${name}` : name, row = rows.get(id) ?? { id, name, title: LAYER_TITLES[name] ?? name, depth: id.split('.').length - 1, frames: 0, bytes: 0 }; row.frames++; row.bytes += p.frame.length; rows.set(id, row); return id }, '')
  }
  const list = [...rows.values()], walk = parent => list.filter(row => row.id.startsWith(parent) && !row.id.slice(parent.length).includes('.')).sort((a, b) => b.frames - a.frames || (a.id < b.id ? -1 : 1)).flatMap(row => [{ ...row, share: net.packets.length ? Math.round((row.frames / net.packets.length) * 1000) / 10 : 0 }, ...walk(`${row.id}.`)])
  return { frames: net.packets.length, bytes: total, rows: walk('') }
}

/** Shannon entropy of a text in bits per character. It cannot exceed log2 of the length, so short ordinary names stay low and long encoded ones stand out. */
function textEntropy(value) { const counts = new Map(); for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1); return [...counts.values()].reduce((sum, count) => sum - (count / value.length) * Math.log2(count / value.length), 0) }
/** Mean entropy of the names of a domain, without the domain itself. Joining the names first would not work: ordinary names together use as many letters as hex data. */
function nameEntropy(names) {
  const parts = [...names].slice(0, 2000).map(name => name.split('.').slice(0, -2).join('')).filter(Boolean)
  return parts.length ? parts.reduce((sum, part) => sum + textEntropy(part), 0) / parts.length : 0
}
/** Groups by the last two labels. That is not always the registered domain (example: co.uk), and the view says so. */
const parentName = name => name.split('.').slice(-2).join('.')
function dns(state, args) {
  const { net, when, at, number } = context(state, args), domains = new Map()
  const pairs = net.dns.exchanges.map(({ query, reply, stream: found, question, answer }, index) => {
    const name = question?.name ?? '', type = question ? typeName(question.type) : '', first = query ?? reply, client = query ? query.src : reply.dst, records = (answer?.records ?? []).filter(record => record.section === 0).map(record => ({ name: record.name, type: typeName(record.type), ttl: record.ttl, data: record.text }))
    const rcode = answer ? RCODES[answer.rcode] ?? String(answer.rcode) : '', group = domains.get(parentName(name).toLowerCase()) ?? { domain: parentName(name).toLowerCase(), queries: 0, names: new Set(), nxdomain: 0, unanswered: 0, longest: 0, length: 0, types: new Map(), hosts: new Set(), first }
    group.queries++; group.names.add(name.toLowerCase()); group.nxdomain += rcode === 'NXDOMAIN' ? 1 : 0; group.unanswered += reply ? 0 : 1; group.longest = Math.max(group.longest, name.length); group.length += name.length; group.types.set(type, (group.types.get(type) ?? 0) + 1); group.hosts.add(client)
    domains.set(group.domain, group)
    return {
      id: index + 1, query: number(query), reply: number(reply), ref: at(first), replyRef: at(reply), stream: found.id, transport: found.kind, client, server: query ? query.dst : reply.src, name, type, nameLength: name.length, rcode, answers: records.map(record => `${record.type} ${record.data}`).join(', '), ttl: records.length ? Math.min(...records.map(record => record.ttl)) : null,
      records, ...when(first), delay: query && reply ? ms(reply.time - query.time) : null, authoritative: Boolean(answer && answer.flags & 0x0400), truncated: Boolean(answer && answer.flags & 0x0200),
    }
  })
  const grouped = [...domains.values()].map(group => ({
    domain: group.domain, queries: group.queries, uniqueNames: group.names.size, nxdomain: group.nxdomain, unanswered: group.unanswered, longestName: group.longest, averageLength: Math.round((group.length / group.queries) * 10) / 10, entropy: Math.round(nameEntropy(group.names) * 100) / 100,
    types: [...group.types].map(([type, count]) => `${type} ${count}`).join(', '), clients: [...group.hosts].join(', '), ...when(group.first),
  })).sort((a, b) => b.queries - a.queries || (a.domain < b.domain ? -1 : 1))
  return { total: pairs.length, pairs: page(pairs, args), domains: grouped.slice(0, LIMITS.rows) }
}

const NO_RESPONSE = 'No response header for this request is in the capture. If the server sent data, it is only in the stream file'
function http(state, args) {
  const { container, net, when, at, number } = context(state, args), path = source => container.extra.paths.has(source) ? `${container.ref}:${container.extra.paths.get(source)}` : null
  const rows = net.http.flatMap(({ stream: found, pairs }) => pairs.map(pair => ({ found, ...pair }))).sort((a, b) => (a.request ?? a.response).first.number - (b.request ?? b.response).first.number)
  const pairs = rows.map(({ found, request, response }, index) => {
    const size = message => message?.body.parts.length ? entityOf(net, message).data.length : 0, host = request ? header(request, 'host') || found.serverSide.ip : ''
    return {
      id: index + 1, request: number(request?.last), response: number(response?.last), ref: at((request ?? response).last), responseRef: at(response?.last), stream: found.id, client: endpoint(found.clientSide), server: endpoint(found.serverSide), method: request?.method ?? '', host, uri: request?.uri ?? '', url: request ? fullUri(request, found.serverSide.ip) : '',
      status: response?.status ?? null, reason: response?.reason ?? '', type: response ? contentType(response) : '', agent: request ? header(request, 'user-agent') : '', referrer: request ? header(request, 'referer') : '', requestSize: size(request), responseSize: size(response),
      complete: Boolean((!request || request.body.complete) && response?.body.complete), notes: [request && noteOf(request), response ? noteOf(response) : NO_RESPONSE].filter(Boolean), requestPath: path(request), responsePath: path(response),
      ...when((request ?? response).last), duration: request && response ? ms(response.last.time - request.first.time) : null, headers: { request: request?.headers.map(item => `${item.name}: ${item.value}`) ?? [], response: response?.headers.map(item => `${item.name}: ${item.value}`) ?? [] },
    }
  })
  return { total: pairs.length, pairs: page(pairs, args) }
}

function tls(state, args) {
  const { container, net, when, at, number } = context(state, args)
  const sessions = net.tls.map(session => {
    const { stream: found, offer, answer, certificates, records } = session, hello = offer?.hello, reply = answer?.hello, packetOf = message => message ? found.sides[message.record.way].completed(message.record.from, message.record.to) : null, first = packetOf(offer) ?? found.start, data = way => records.filter(record => record.type === 23 && record.way === way).reduce((sum, record) => sum + record.size, 0)
    return {
      id: found.id, stream: found.id, client: endpoint(found.clientSide), server: endpoint(found.serverSide), hello: number(packetOf(offer)), reply: number(packetOf(answer)), ref: at(first), ...when(first), sni: hello?.sni ?? '', version: VERSIONS[session.version] ?? '', offeredVersions: (hello?.versions.length ? hello.versions : hello ? [hello.version] : []).filter(value => VERSIONS[value]).map(value => VERSIONS[value]).join(', '),
      cipher: reply ? suiteName(reply.suites[0]) : '', offeredCiphers: hello?.suites.map(suiteName) ?? [], alpn: reply?.alpn.join(', ') ?? '', offeredAlpn: hello?.alpn.join(', ') ?? '', ja3: hello?.ja3 ?? '', ja3String: hello?.ja3String ?? '', ja3s: reply?.ja3 ?? '', ja3sString: reply?.ja3String ?? '', retry: session.retry, bytesUp: data(found.client), bytesDown: data(1 - found.client),
      certificates: certificates.map((item, i) => ({ index: i + 1, size: item.size, problem: item.problem ?? '', subject: item.info?.subject ?? '', issuer: item.info?.issuer ?? '', start: item.info?.start ?? '', until: item.info?.until ?? '', alternatives: item.info?.alternatives ?? [], serial: item.info?.serial ?? '', key: item.info?.key ?? '', signature: item.info?.signature ?? '', selfIssued: Boolean(item.info?.selfIssued), authority: Boolean(item.info?.authority), path: container.extra.paths.has(item) ? `${container.ref}:${container.extra.paths.get(item)}` : null })),
      notes: [certificates.length ? 'The certificate signature was not verified' : session.version === 0x0304 ? 'TLS 1.3 encrypts the certificate' : '', session.stopped].filter(Boolean),
    }
  })
  return { total: sessions.length, sessions: page(sessions, args) }
}

export const ops = { 'net.frame': frame, 'net.stream': stream, 'net.conversations': conversations, 'net.hierarchy': hierarchy, 'net.dns': dns, 'net.http': http, 'net.tls': tls }

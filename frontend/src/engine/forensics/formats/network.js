/**
 * Network captures (PCAP and PCAPNG): one row per frame, the files that HTTP, mail and TLS carried in the clear, both
 * directions of every TCP connection, and the operations of the Packets tab. This is VoltQuest's own parser. It covers the
 * protocols named here; IP fragments are not put back together, and QUIC, HTTP/2 and encrypted data are not decoded.
 */
import { LIMITS } from '../limits.js'
import { analyse, entityOf } from './network-analysis.js'
import { RCODES, typeName } from './network-dns.js'
import { bodyName, contentType, fullUri, header } from './network-http.js'
import { flagText, icmpName } from './network-packet.js'
import { ops } from './network-ops.js'
import { VERSIONS, suiteName } from './network-tls.js'

/** Field names of the packet table in display order. The dotted names can be used in the filter. */
const COLUMNS = `src dst protocol length info stream dns.qry.name http.host tls.sni time frame.number frame.time_relative eth.src eth.dst vlan.id ip.src ip.dst ip.ttl ip.id ipv6.src ipv6.dst ipv6.hlim tcp.sport tcp.dport tcp.flags tcp.seq tcp.ack tcp.len tcp.stream tcp.analysis
udp.sport udp.dport udp.length udp.stream icmp.type icmp.seq arp.opcode arp.src.ip arp.src.mac arp.dst.ip dns.qry.type dns.id dns.rcode dns.answers dhcp.type dhcp.hostname dhcp.ip http.request.method http.request.uri http.user_agent http.referer http.status http.content_type http.length
tls.record tls.version tls.cipher tls.alpn tls.ja3 tls.ja3s tls.subject smtp.command smtp.response mail.from mail.to mail.subject checksum notes frame.comment`.split(/\s+/)

/** Values of one frame, all as text, only those that exist. */
function cellsOf(p) {
  const cells = { src: p.src, dst: p.dst, protocol: p.protocol, length: p.frame.length, info: p.info, 'frame.number': p.number, 'frame.time_relative': p.frame.stamp ? (p.time / 1e9).toFixed(p.frame.stamp.source === 'Unix nanoseconds' ? 9 : 6) : '', 'frame.comment': p.frame.comment }, set = (name, value) => { if (value !== undefined && value !== null && value !== '') cells[name] = cells[name] ? `${cells[name]}, ${value}` : value }
  for (const layer of p.layers) {
    if (layer.quoted) continue
    if (layer.kind === 'eth') { set('eth.src', layer.src); set('eth.dst', layer.dst) }
    if (layer.kind === 'vlan') set('vlan.id', layer.id)
    if (layer.kind === 'arp') { set('arp.opcode', { 1: 'request', 2: 'reply' }[layer.opcode] ?? layer.opcode); set('arp.src.ip', layer.senderIp); set('arp.src.mac', layer.senderMac); set('arp.dst.ip', layer.targetIp) }
  }
  if (p.ip) { const name = p.ip.version === 4 ? 'ip' : 'ipv6'; set(`${name}.src`, p.src); set(`${name}.dst`, p.dst); set(name === 'ip' ? 'ip.ttl' : 'ipv6.hlim', p.ip.ttl); set('ip.id', p.ip.id) }
  if (p.icmp) { set('icmp.type', icmpName(p.icmp) ?? p.icmp.type); if (p.icmp.echo) set('icmp.seq', p.icmp.seq) }
  if (p.stream) cells.stream = p.stream.id
  if (p.tcp) { const { tcp } = p; set('tcp.sport', tcp.sport); set('tcp.dport', tcp.dport); set('tcp.flags', flagText(tcp.flags)); set('tcp.seq', tcp.view.seq); set('tcp.ack', tcp.view.ack); set('tcp.len', tcp.len); set('tcp.stream', tcp.view.stream); set('tcp.analysis', tcp.view.labels.map(label => label.text.slice(5, -1)).join(', ')) }
  if (p.udp) { set('udp.sport', p.udp.sport); set('udp.dport', p.udp.dport); set('udp.length', p.udp.length); set('udp.stream', p.udp.stream) }
  const state = [p.ip?.sum, p.icmp?.sum, p.tcp?.sum, p.udp?.sum].map(sum => sum?.state)
  set('checksum', state.includes('bad') ? 'bad' : state.includes('partial') ? 'partial' : ''); set('notes', p.notes.join('. '))
  for (const { kind, message, record, session, item } of p.items) {
    if (kind === 'dns') {
      const [question] = message.questions
      set('dns.qry.name', question?.name); set('dns.qry.type', question && typeName(question.type)); set('dns.id', `0x${message.id.toString(16).padStart(4, '0')}`)
      if (message.response) { set('dns.rcode', RCODES[message.rcode] ?? message.rcode); set('dns.answers', message.records.filter(row => row.section === 0).map(row => row.text).join(', ')) }
    }
    if (kind === 'dhcp') { set('dhcp.type', message.options.find(option => option.code === 53)?.value.replace(/ \(\d+\)$/, '')); set('dhcp.hostname', message.hostname); set('dhcp.ip', message.yours === '0.0.0.0' ? message.options.find(option => option.code === 50)?.value : message.yours) }
    if (kind === 'http') {
      const request = message.kind === 'request' ? message : message.request
      if (message.kind === 'request') { set('http.host', header(message, 'host')); set('http.request.method', message.method); set('http.request.uri', message.uri); set('http.user_agent', header(message, 'user-agent')); set('http.referer', header(message, 'referer')) } else { set('http.status', message.status); if (request) { set('http.host', header(request, 'host')); set('http.request.uri', request.uri) } }
      set('http.content_type', contentType(message)); if (message.body.parts.length) set('http.length', message.body.to - message.bodyAt)
    }
    if (kind === 'tls') {
      for (const { hello, certificates } of record.messages) {
        if (hello?.client) { set('tls.sni', hello.sni); set('tls.ja3', hello.ja3); set('tls.alpn', hello.alpn.join(', ')) } else if (hello) { set('tls.version', VERSIONS[session.version]); set('tls.cipher', suiteName(hello.suites[0])); set('tls.alpn', hello.alpn.join(', ')); set('tls.ja3s', hello.ja3) }
        for (const certificate of certificates ?? []) set('tls.subject', certificate.info?.subject)
      }
      set('tls.record', { 20: 'change cipher spec', 21: 'alert', 22: 'handshake', 23: 'application data' }[record.type])
    }
    if (kind === 'smtp') { if (item.kind === 'mail') { set('mail.from', item.sender); set('mail.to', item.recipients.join(', ')); set('mail.subject', item.subject) } else set(item.kind === 'reply' ? 'smtp.response' : 'smtp.command', item.lines[0].text) }
  }
  return Object.fromEntries(Object.entries(cells).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)]))
}

function warningsOf(net) {
  const { packets } = net, count = test => packets.filter(test).length, list = [...net.capture.warnings]
  const bad = count(p => [p.ip?.sum, p.icmp?.sum, p.tcp?.sum, p.udp?.sum].some(sum => sum?.state === 'bad')), partial = count(p => [p.tcp?.sum, p.udp?.sum].some(sum => sum?.state === 'partial')), cut = count(p => p.frame.captured < p.frame.length), broken = count(p => p.problem), fragments = count(p => p.fragment)
  if (bad) list.push(`Frames with an incorrect checksum: ${bad}. A capture made on the sending computer often shows this, because its network card fills in checksums later (checksum offload). Otherwise the frame was damaged or changed`)
  if (partial) list.push(`Frames that hold only the pseudo-header checksum: ${partial}. That is normal for frames captured on the computer that sent them (checksum offload)`)
  if (cut) list.push(`Frames cut short during the capture (snap length): ${cut}. The end of their data is missing`)
  if (broken) list.push(`Frames that could not be decoded completely: ${broken}`)
  if (fragments) list.push(`IP fragments: ${fragments}. They are listed but not put back together`)
  return list
}
const duration = ns => { const s = ns / 1e9; return s < 60 ? `${s.toFixed(6)} s` : `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${(s % 60).toFixed(3).padStart(6, '0')} (h:mm:ss)` }
function summary(net) {
  const { packets, capture, streams } = net, timed = packets.filter(p => p.frame.stamp).sort((a, b) => a.time - b.time)
  return {
    ...capture.info, Frames: packets.length, 'Bytes on the wire': packets.reduce((sum, p) => sum + p.frame.length, 0), ...(timed.length ? { 'First frame': timed[0].frame.stamp.iso, 'Last frame': timed.at(-1).frame.stamp.iso, Duration: duration(timed.at(-1).time - timed[0].time) } : {}),
    'TCP streams': streams.tcp.length, 'UDP streams': streams.udp.length, 'Read by': 'VoltQuest parser',
  }
}

function readFrames(bytes) {
  const net = analyse(bytes), used = new Set()
  const rows = net.packets.map(p => {
    const cells = cellsOf(p)
    for (const key of Object.keys(cells)) used.add(key)
    return { id: `frame/${p.number}`, cells, stamp: p.frame.stamp, kind: p.protocol, text: `${p.src} → ${p.dst} ${p.protocol} ${p.info}` }
  })
  return { title: net.capture.format === 'pcapng' ? 'PCAPNG capture' : 'PCAP capture', info: summary(net), columns: COLUMNS.filter(name => used.has(name)), rows, warnings: warningsOf(net) }
}

/** The capture as a folder: `/http`, `/mail`, `/tls` and `/streams`. */
function openCapture(bytes) {
  const net = analyse(bytes), entries = [], used = new Map(), paths = new Map(), warnings = warningsOf(net)
  function add(source, path, packet, data, extra) {
    if (entries.length >= LIMITS.entries) return
    let unique = path, n = used.get(path) ?? 1
    while (used.has(unique)) unique = path.replace(/(\.[^./]*)?$/, `-${++n}$1`)
    used.set(path, n).set(unique, 1); paths.set(source, unique)
    entries.push({ path: unique, dir: false, size: data.length, times: packet?.frame.stamp ? { modified: packet.frame.stamp } : {}, ...extra, read: () => data })
  }
  let incomplete = 0
  const done = message => (message.last ?? message.first).number
  for (const { stream, requests, responses } of net.http) for (const message of [...requests, ...responses].sort((a, b) => done(a) - done(b))) {
    if (!message.body.parts.length) continue
    const entity = entityOf(net, message), request = message.kind === 'request' ? message : message.request, number = done(message)
    if (!message.body.complete) incomplete++
    add(message, `/http/frame-${number}/${bodyName(message)}`, (request ?? message).first, entity.data, {
      source: request ? `${request.method} ${fullUri(request, stream.serverSide.ip)}` : `Answer from ${stream.serverSide.ip} without its request`, direction: message.kind === 'request' ? 'client to server' : 'server to client',
      stream: stream.id, contentType: contentType(message) || 'not declared', ...(entity.encoding ? { contentEncoding: entity.encoding, storedSize: entity.stored } : {}), complete: message.body.complete, ...(entity.note ? { note: entity.note } : {}),
    })
  }
  for (const { stream, mail } of net.mails) {
    if (!mail.complete) incomplete++
    const note = [mail.part ? 'One part of a mail that was sent in several BDAT chunks. The parts are not joined' : '', mail.complete || (mail.part && !mail.missing) ? '' : mail.missing ? `Incomplete: ${mail.missing} bytes are missing and filled with zeros` : 'Incomplete: the end of the message is not in the capture', mail.doubtful ? 'The envelope may be incomplete, because a part of the dialogue before this mail is not in the capture' : ''].filter(Boolean).join('. ')
    add(mail, `/mail/frame-${mail.packet.number}/message.eml`, mail.first, mail.data, { source: `SMTP to ${stream.serverSide.ip}`, stream: stream.id, envelopeFrom: mail.sender, envelopeTo: mail.recipients.join(', '), complete: mail.complete, ...(note ? { note } : {}) })
  }
  for (const session of net.tls) {
    let index = 0
    for (const message of session.messages) for (const certificate of message.certificates ?? []) {
      const packet = session.stream.sides[message.record.way].completed(message.record.from, message.record.to)
      add(certificate, `/tls/frame-${packet.number}/certificate-${++index}.der`, packet, certificate.data, { source: `TLS handshake of ${session.offer?.hello.sni || session.stream.serverSide.ip}`, stream: session.stream.id, ...(certificate.info ? { subject: certificate.info.subject } : {}), note: 'The signature was not verified' })
    }
  }
  for (const stream of net.streams.tcp) for (const [way, side] of [['client', stream.clientSide], ['server', stream.serverSide]]) {
    if (!side.data.length) continue
    const lost = side.missing(0, side.length), doubtful = side.doubtful(0, side.length), notes = [...side.notes, ...(doubtful ? [doubtful] : []), ...(lost ? [`${lost} bytes are missing. Inside the file they are filled with zeros`] : []), ...(stream.assumed ? ['The start of the connection is not in the capture, so which side is the client is an assumption'] : [])]
    add(side, `/streams/${stream.id}-${way}.bin`, stream.start, side.data, { source: `${side.ip} port ${side.port}`, stream: stream.id, complete: side.complete && !stream.assumed, ...(notes.length ? { note: notes.join('. ') } : {}) })
  }
  if (incomplete) warnings.push(`Transferred files that are incomplete: ${incomplete}. Their notes say what is missing from the capture`)
  if (entries.length >= LIMITS.entries) warnings.push(`Only the first ${LIMITS.entries} files are listed`)
  return { label: net.capture.format === 'pcapng' ? 'PCAPNG capture' : 'PCAP capture', info: summary(net), entries, warnings, extra: { net, paths } }
}

const types = value => ({ pcap: value, pcapng: value })
export default { openers: types(openCapture), readers: types(readFrames), views: types(['packets']), ops }

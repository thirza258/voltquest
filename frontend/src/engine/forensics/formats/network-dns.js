/** DNS messages (RFC 1035) with name compression, and DHCP messages (RFC 2131). Unknown record types are shown as hex. */
import { FormatError, be16, be32, hex, latin1, need, slice } from '../bytes.js'
import { hex16, ip4, ip6, macText } from './network-fields.js'

const TYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 10: 'NULL', 12: 'PTR', 13: 'HINFO', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 35: 'NAPTR', 39: 'DNAME', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 50: 'NSEC3', 52: 'TLSA', 64: 'SVCB', 65: 'HTTPS', 99: 'SPF', 251: 'IXFR', 252: 'AXFR', 255: 'ANY', 257: 'CAA' }
const MEANING = { 1: 'Host Address', 2: 'authoritative Name Server', 5: 'Canonical NAME for an alias', 6: 'Start Of a zone of Authority', 12: 'domain name PoinTeR', 15: 'Mail eXchange', 16: 'Text strings', 28: 'IP6 Address', 33: 'Server Selection' }
const CLASSES = { 1: 'IN', 3: 'CH', 4: 'HS', 254: 'NONE', 255: 'ANY' }
export const RCODES = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED', 6: 'YXDOMAIN', 7: 'YXRRSET', 8: 'NXRRSET', 9: 'NOTAUTH', 10: 'NOTZONE' }
const RCODE_TEXT = { 0: 'No error', 1: 'Format error', 2: 'Server failure', 3: 'No such name', 4: 'Not implemented', 5: 'Refused', 6: 'Name exists', 7: 'RRset exists', 8: 'RRset does not exist', 9: 'Not authoritative', 10: 'Name out of zone' }
const OPCODES = { 0: 'Standard query', 1: 'Inverse query', 2: 'Server status request', 4: 'Zone change notification', 5: 'Dynamic update' }
const SECTIONS = ['Answers', 'Authoritative nameservers', 'Additional records']
const MAX_RECORDS = 500
export const typeName = type => TYPES[type] ?? `TYPE${type}`
const typeText = type => TYPES[type] ? `${TYPES[type]} (${type})${MEANING[type] ? ` (${MEANING[type]})` : ''}` : `Unknown (${type})`
const span = value => { const parts = [[86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']].flatMap(([unit, label]) => { const count = Math.floor(value / unit); value %= unit; return count ? [`${count} ${label}${count > 1 ? 's' : ''}`] : [] }); return parts.join(', ') || '0 seconds' }

/** Name at `at`, following compression pointers. A pointer has to point backwards, so a crafted loop cannot run forever. */
function name(b, at, start, stop) {
  const labels = []
  let o = at, end = null, size = 0, limit = at
  for (;;) {
    if (o >= stop) throw new FormatError(`The DNS name at offset ${at} runs past the message`)
    const count = b[o]
    if (count === 0) { end ??= o + 1; break }
    if (count >= 0xc0) {
      const to = start + (be16(b, o) & 0x3fff)
      end ??= o + 2
      if (to >= limit) throw new FormatError(`The DNS name at offset ${at} has a pointer that does not point back`)
      o = limit = to; continue
    }
    if (count > 63 || o + 1 + count > stop || (size += count + 1) > 255) throw new FormatError(`The DNS name at offset ${at} is not valid`)
    let label = ''
    for (let i = o + 1; i <= o + count; i++) label += b[i] > 0x20 && b[i] < 0x7f && b[i] !== 0x2e ? String.fromCharCode(b[i]) : `\\${String(b[i]).padStart(3, '0')}`
    labels.push(label); o += count + 1
  }
  return { text: labels.join('.') || '<Root>', end }
}

/** `{ text, fields }`: the data of one record as text, and its parts with offsets. */
function recordData(b, type, at, size, start, stop) {
  const label = (key, title, o = at) => { const found = name(b, o, start, stop); return [key, title, found.text, o, Math.min(found.end, at + size) - o] }
  if (type === 1 && size === 4) return { text: ip4(b, at), fields: [['dns.a', 'Address', ip4(b, at), at, 4]] }
  if (type === 28 && size === 16) return { text: ip6(b, at), fields: [['dns.aaaa', 'AAAA Address', ip6(b, at), at, 16]] }
  const single = { 2: ['dns.ns', 'Name Server'], 5: ['dns.cname', 'CNAME'], 12: ['dns.ptr.domain_name', 'Domain Name'], 39: ['dns.dname', 'Dname'] }[type]
  if (single) { const field = label(...single); return { text: field[2], fields: [field] } }
  if (type === 15 && size > 2) { const host = label('dns.mx.mail_exchange', 'Mail Exchange', at + 2); return { text: `${be16(b, at)} ${host[2]}`, fields: [['dns.mx.preference', 'Preference', be16(b, at), at, 2], host] } }
  if (type === 16 || type === 99) {
    const fields = []
    for (let o = at; o < at + size; o += b[o] + 1) { const count = Math.min(b[o], at + size - o - 1); fields.push(['dns.txt.length', 'TXT Length', b[o], o, 1], ['dns.txt', 'TXT', latin1(slice(b, o + 1, count)), o + 1, count]) }
    return { text: fields.filter(([key]) => key === 'dns.txt').map(field => field[2]).join(''), fields }
  }
  if (type === 6) {
    const primary = label('dns.soa.mname', 'Primary name server'), box = label('dns.soa.rname', "Responsible authority's mailbox", at + primary[4]), o = at + primary[4] + box[4], fields = [primary, box]
    need(b, o, 20, 'SOA record')
    for (const [i, [key, title]] of [['serial_number', 'Serial Number'], ['refresh_interval', 'Refresh Interval'], ['retry_interval', 'Retry Interval'], ['expire_limit', 'Expire limit'], ['minimum_ttl', 'Minimum TTL']].entries()) fields.push([`dns.soa.${key}`, title, i ? `${be32(b, o + i * 4)} (${span(be32(b, o + i * 4))})` : be32(b, o), o + i * 4, 4])
    return { text: fields.map(field => String(field[2]).replace(/ \(.*\)$/, '')).join(' '), brief: primary[2], fields }
  }
  if (type === 33 && size > 6) { const target = label('dns.srv.target', 'Target', at + 6); return { text: `${be16(b, at)} ${be16(b, at + 2)} ${be16(b, at + 4)} ${target[2]}`, fields: [['dns.srv.priority', 'Priority', be16(b, at), at, 2], ['dns.srv.weight', 'Weight', be16(b, at + 2), at + 2, 2], ['dns.srv.port', 'Port', be16(b, at + 4), at + 4, 2], target] } }
  return { text: hex(b.subarray(at, at + Math.min(size, 32))) + (size > 32 ? '…' : ''), fields: size ? [['dns.data', 'Data', `${hex(b.subarray(at, at + Math.min(size, 32)))}${size > 32 ? '…' : ''}`, at, size]] : [] }
}

export function parseDns(b, at, stop) {
  need(b, at, 12, 'DNS header')
  const flags = be16(b, at + 2), counts = [4, 6, 8, 10].map(o => be16(b, at + o)), message = { at, id: be16(b, at), flags, response: Boolean(flags & 0x8000), opcode: (flags >> 11) & 15, rcode: flags & 15, counts, questions: [], records: [], problem: '' }
  // A UDP payload on port 53 can be anything; a header no DNS message has says it is not DNS.
  if (flags & 0x0040 || !OPCODES[message.opcode] || counts[0] > 64) throw new FormatError('This does not look like a DNS message')
  let o = at + 12
  try {
    for (let i = 0; i < counts[0]; i++) {
      const found = name(b, o, at, stop)
      need(b, found.end, 4, 'DNS question')
      message.questions.push({ name: found.text, at: o, nameEnd: found.end, type: be16(b, found.end), class: be16(b, found.end + 2), end: found.end + 4 })
      o = found.end + 4
    }
    for (const section of [0, 1, 2]) for (let i = 0; i < counts[section + 1]; i++) {
      if (message.records.length >= MAX_RECORDS) { message.problem = `Only the first ${MAX_RECORDS} records are shown`; return Object.assign(message, { end: stop }) }
      const found = name(b, o, at, stop), head = found.end
      need(b, head, 10, 'DNS record')
      const type = be16(b, head), size = be16(b, head + 8), record = { section, name: found.text, at: o, nameEnd: head, type, class: be16(b, head + 2), ttl: be32(b, head + 4), dataAt: head + 10, size, end: head + 10 + size }
      if (record.end > stop) throw new FormatError(`The DNS record at offset ${o} runs past the message`)
      message.records.push(Object.assign(record, recordData(b, type, record.dataAt, size, at, record.end)))
      o = record.end
    }
  } catch (error) { if (!(error instanceof FormatError)) throw error; if (!message.questions.length) throw error; message.problem = error.message }
  return Object.assign(message, { end: o })
}

export function dnsInfo(message) {
  const { questions, records, response, rcode } = message
  const parts = [`${OPCODES[message.opcode]}${response ? ' response' : ''} ${hex16(message.id)}`, ...(response && rcode ? [RCODE_TEXT[rcode] ?? `Code ${rcode}`] : []), ...questions.map(q => `${typeName(q.type)} ${q.name}`)]
  for (const record of records) parts.push([16, 41, 99].includes(record.type) || !TYPES[record.type] ? typeName(record.type) : `${typeName(record.type)} ${record.brief ?? record.text}`)
  return `${parts.join(' ')}${message.problem ? '[Malformed Packet]' : ''}`
}

export function describeDns(node, m, shift = 0) {
  const add = (parent, key, title, value, at, size) => parent.add(key, title, value, at + shift, size), { at, flags } = m
  add(node, 'dns.id', 'Transaction ID', hex16(m.id), at, 2)
  const set = add(node, 'dns.flags', 'Flags', `${hex16(flags)} ${OPCODES[m.opcode]}${m.response ? ` response, ${RCODE_TEXT[m.rcode] ?? m.rcode}` : ''}`, at + 2, 2), bit = (key, title, mask, on, off) => add(set, `dns.flags.${key}`, title, flags & mask ? on : off, at + 2, 2)
  bit('response', 'Response', 0x8000, 'Message is a response', 'Message is a query'); add(set, 'dns.flags.opcode', 'Opcode', `${OPCODES[m.opcode]} (${m.opcode})`, at + 2, 2)
  if (m.response) bit('authoritative', 'Authoritative', 0x0400, 'Server is an authority for domain', 'Server is not an authority for domain')
  bit('truncated', 'Truncated', 0x0200, 'Message is truncated', 'Message is not truncated'); bit('recdesired', 'Recursion desired', 0x0100, 'Do query recursively', "Don't do query recursively")
  if (m.response) { bit('recavail', 'Recursion available', 0x0080, 'Server can do recursive queries', "Server can't do recursive queries"); add(set, 'dns.flags.rcode', 'Reply code', `${RCODE_TEXT[m.rcode] ?? 'Unknown'} (${m.rcode})`, at + 2, 2) }
  for (const [i, [key, title]] of [['queries', 'Questions'], ['answers', 'Answer RRs'], ['auth_rr', 'Authority RRs'], ['add_rr', 'Additional RRs']].entries()) add(node, `dns.count.${key}`, title, m.counts[i], at + 4 + i * 2, 2)
  if (m.questions.length) {
    const list = add(node, '', 'Queries', `${m.questions.length}`, m.questions[0].at, m.questions.at(-1).end - m.questions[0].at)
    for (const q of m.questions) {
      const item = add(list, '', q.name, `type ${typeName(q.type)}, class ${CLASSES[q.class & 0x7fff] ?? q.class}`, q.at, q.end - q.at)
      add(item, 'dns.qry.name', 'Name', q.name, q.at, q.nameEnd - q.at); add(item, 'dns.qry.name.len', 'Name Length', q.name.length, q.at, q.nameEnd - q.at)
      add(item, 'dns.qry.type', 'Type', typeText(q.type), q.nameEnd, 2); add(item, 'dns.qry.class', 'Class', `${CLASSES[q.class & 0x7fff] ?? 'Unknown'} (${hex16(q.class)})`, q.nameEnd + 2, 2)
    }
  }
  for (const section of [0, 1, 2]) {
    const rows = m.records.filter(record => record.section === section)
    if (!rows.length) continue
    const list = add(node, '', SECTIONS[section], `${rows.length}`, rows[0].at, rows.at(-1).end - rows[0].at)
    for (const r of rows) {
      const item = add(list, '', r.name, `type ${typeName(r.type)}, ${r.text}`, r.at, r.end - r.at), opt = r.type === 41
      add(item, r.type === 33 ? '' : 'dns.resp.name', 'Name', r.name, r.at, r.nameEnd - r.at); add(item, 'dns.resp.type', 'Type', typeText(r.type), r.nameEnd, 2)
      if (opt) add(item, 'dns.rr.udp_payload_size', 'UDP payload size', r.class, r.nameEnd + 2, 2)
      else { add(item, 'dns.resp.class', 'Class', `${CLASSES[r.class & 0x7fff] ?? 'Unknown'} (${hex16(r.class)})`, r.nameEnd + 2, 2); add(item, 'dns.resp.ttl', 'Time to live', `${r.ttl} (${span(r.ttl)})`, r.nameEnd + 4, 4) }
      add(item, 'dns.resp.len', 'Data length', r.size, r.nameEnd + 8, 2)
      for (const field of r.fields) add(item, ...field)
    }
  }
}

// -- DHCP ---------------------------------------------------------------------------------------
const DHCP_TYPES = { 1: 'Discover', 2: 'Offer', 3: 'Request', 4: 'Decline', 5: 'ACK', 6: 'NAK', 7: 'Release', 8: 'Inform' }
/** code: [filter name (a part after `dhcp.option.`, or a whole name), label, how the value is written] */
const DHCP_OPTIONS = {
  1: ['subnet_mask', 'Subnet Mask', 'ip'], 3: ['router', 'Router', 'ips'], 6: ['domain_name_server', 'Domain Name Server', 'ips'], 12: ['hostname', 'Host Name', 'text'], 15: ['domain_name', 'Domain Name', 'text'], 28: ['broadcast_address', 'Broadcast Address', 'ip'],
  42: ['ntp_server', 'Network Time Protocol Servers', 'ips'], 50: ['requested_ip_address', 'Requested IP Address', 'ip'], 51: ['ip_address_lease_time', 'IP Address Lease Time', 'time'], 53: ['dhcp', 'DHCP Message Type', 'type'], 54: ['dhcp_server_id', 'DHCP Server Identifier', 'ip'],
  55: ['request_list_item', 'Parameter Request List', 'list'], 57: ['dhcp_max_message_size', 'Maximum DHCP Message Size', 'u16'], 58: ['renewal_time_value', 'Renewal Time Value', 'time'], 59: ['rebinding_time_value', 'Rebinding Time Value', 'time'], 60: ['vendor_class_id', 'Vendor class identifier', 'text'], 61: ['dhcp.client_id', 'Client identifier', 'client'], 81: ['dhcp.fqdn.name', 'Client Fully Qualified Domain Name', 'fqdn'],
}
export function parseDhcp(b, at, stop) {
  need(b, at, 240, 'DHCP message')
  if (be32(b, at + 236) !== 0x63825363 || b[at] < 1 || b[at] > 2) throw new FormatError('This does not look like a DHCP message')
  const m = { at, op: b[at], id: be32(b, at + 4), flags: be16(b, at + 10), client: ip4(b, at + 12), yours: ip4(b, at + 16), next: ip4(b, at + 20), relay: ip4(b, at + 24), mac: macText(b, at + 28), options: [], type: 0, hostname: '', problem: '' }
  for (let o = at + 240; o < stop && b[o] !== 255;) {
    if (b[o] === 0) { o++; continue }
    const code = b[o], size = o + 1 < stop ? b[o + 1] : 0, from = o + 2
    if (from + size > stop) { m.problem = `Option ${code} runs past the message`; break }
    const [key, label, form] = DHCP_OPTIONS[code] ?? ['value', `Option ${code}`, 'hex'], raw = b.subarray(from, from + size)
    const value = form === 'text' ? latin1(raw).replace(/\0+$/, '') : form === 'ip' && size === 4 ? ip4(b, from) : form === 'ips' && size % 4 === 0 ? Array.from({ length: size / 4 }, (_, i) => ip4(b, from + i * 4)).join(', ') : form === 'time' && size === 4 ? `${span(be32(b, from))} (${be32(b, from)})` : form === 'type' && size === 1 ? `${DHCP_TYPES[raw[0]] ?? 'Unknown'} (${raw[0]})` : form === 'list' ? [...raw].join(', ') : form === 'u16' && size === 2 ? String(be16(b, from)) : form === 'client' && size === 7 ? hex(raw.subarray(1), ':') : form === 'fqdn' && size > 3 ? latin1(raw.subarray(3)) : hex(raw)
    m.options.push({ code, key: key.includes('.') ? key : `dhcp.option.${key}`, label, value, at: o, size })
    if (code === 53 && size === 1) m.type = raw[0]
    if (code === 12) m.hostname = value
    o = from + size
  }
  return m
}
export const dhcpName = m => DHCP_TYPES[m.type] ?? (m.op === 1 ? 'Boot Request' : 'Boot Reply')
export const dhcpInfo = m => `DHCP ${dhcpName(m).padEnd(8)} - Transaction ID 0x${m.id.toString(16).padStart(8, '0')}`
export function describeDhcp(node, m, b) {
  const { at } = m
  node.add('dhcp.type', 'Message type', m.op === 1 ? 'Boot Request (1)' : 'Boot Reply (2)', at, 1); node.add('dhcp.hw.type', 'Hardware type', b[at + 1] === 1 ? 'Ethernet (0x01)' : b[at + 1], at + 1, 1); node.add('dhcp.hw.len', 'Hardware address length', b[at + 2], at + 2, 1); node.add('dhcp.hops', 'Hops', b[at + 3], at + 3, 1)
  node.add('dhcp.id', 'Transaction ID', `0x${m.id.toString(16).padStart(8, '0')}`, at + 4, 4); node.add('dhcp.secs', 'Seconds elapsed', be16(b, at + 8), at + 8, 2); node.add('dhcp.flags', 'Bootp flags', `${hex16(m.flags)}${m.flags & 0x8000 ? ', Broadcast flag (Broadcast)' : ' (Unicast)'}`, at + 10, 2)
  node.add('dhcp.ip.client', 'Client IP address', m.client, at + 12, 4); node.add('dhcp.ip.your', 'Your (client) IP address', m.yours, at + 16, 4); node.add('dhcp.ip.server', 'Next server IP address', m.next, at + 20, 4); node.add('dhcp.ip.relay', 'Relay agent IP address', m.relay, at + 24, 4)
  node.add('dhcp.hw.mac_addr', 'Client MAC address', m.mac, at + 28, 6); node.add('dhcp.cookie', 'Magic cookie', 'DHCP', at + 236, 4)
  for (const { code, key, label, value, at: o, size } of m.options) {
    const item = node.add('dhcp.option.type', 'Option', `(${code}) ${label}${code === 53 ? ` (${dhcpName(m)})` : /_(address|mask|id)$/.test(key) && size === 4 ? ` (${value})` : ''}`, o, size + 2)
    item.add('dhcp.option.length', 'Length', size, o + 1, 1)
    if (code === 55) for (let i = 0; i < size; i++) item.add(key, 'Parameter Request List Item', `(${b[o + 2 + i]}) ${DHCP_OPTIONS[b[o + 2 + i]]?.[1] ?? 'Unknown'}`, o + 2 + i, 1)
    else if (code === 61 && size === 7) { item.add('dhcp.hw.type', 'Hardware type', b[o + 2] === 1 ? 'Ethernet (0x01)' : b[o + 2], o + 2, 1); item.add('dhcp.hw.mac_addr', 'Client MAC address', value, o + 3, 6) }
    else if (code === 81 && size > 3) item.add(key, 'Client name', value, o + 5, size - 3)
    else if (size) item.add(key, code === 53 ? 'DHCP' : label, value, o + 2, size)
  }
}

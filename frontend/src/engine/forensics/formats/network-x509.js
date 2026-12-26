/**
 * X.509 certificates in DER, as far as an examiner reads them: names, dates, alternative names, key type. The signature is
 * not verified, and nothing here says whether a browser would trust the certificate.
 */
import { FormatError, hex, latin1, need, text } from '../bytes.js'
import { ip4, ip6 } from './network-fields.js'

const OIDS = {
  '2.5.4.3': 'CN', '2.5.4.5': 'serialNumber', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU', '1.2.840.113549.1.9.1': 'emailAddress', '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.1.1': 'RSA', '1.2.840.10045.2.1': 'EC', '1.3.101.112': 'Ed25519', '1.3.101.110': 'X25519', '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption', '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption', '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption', '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption', '1.2.840.113549.1.1.10': 'rsassaPss',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256', '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384', '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
}
/** One DER element: `{ tag, at, end, start }`; its content is `[start, end)`. */
function element(b, at, stop) {
  need(b, at, 2, 'DER element')
  let size = b[at + 1], start = at + 2
  if (size & 0x80) {
    const count = size & 0x7f
    if (!count || count > 4) throw new FormatError(`The DER length at offset ${at + 1} is not supported`)
    need(b, start, count, 'DER length')
    size = 0
    for (let i = 0; i < count; i++) size = size * 256 + b[start + i]
    start += count
  }
  if (start + size > stop) throw new FormatError(`The DER element at offset ${at} runs past its container`)
  return { tag: b[at], at, start, end: start + size }
}
function children(b, node) { const out = []; for (let at = node.start; at < node.end && out.length < 200;) { const item = element(b, at, node.end); out.push(item); at = item.end } return out }
function oid(b, node) {
  if (node?.tag !== 6) return ''
  const parts = [], { start, end } = node
  for (let at = start, value = 0; at < end; at++) { value = value * 128 + (b[at] & 0x7f); if (!(b[at] & 0x80)) { if (parts.length) parts.push(value); else parts.push(Math.min(2, Math.floor(value / 40)), value - Math.min(2, Math.floor(value / 40)) * 40); value = 0 } }
  return parts.join('.')
}
const string = (b, { tag, start, end }) => tag === 0x1e ? new TextDecoder('utf-16be').decode(b.subarray(start, end)) : tag === 0x0c ? text(b.subarray(start, end)) : latin1(b.subarray(start, end))
/** Distinguished name, most specific part first, as "CN=…, O=…, C=…". */
function names(b, node) { return children(b, node).flatMap(set => children(b, set)).map(pair => { const [key, value] = children(b, pair), id = key ? oid(b, key) : ''; return value ? `${OIDS[id] ?? id}=${string(b, value)}` : '' }).filter(Boolean).reverse().join(', ') }
function time(b, { tag, start, end }) {
  const match = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(latin1(b.subarray(start, end)))
  if (!match || (tag === 0x17) !== (match[1].length === 2)) return ''
  const year = tag === 0x17 ? Number(match[1]) + (Number(match[1]) < 50 ? 2000 : 1900) : Number(match[1]), ms = Date.UTC(year, match[2] - 1, match[3], match[4], match[5], match[6] ?? 0)
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace('.000', '') : ''
}

export function parseCertificate(b, at = 0, stop = b.length) {
  const outer = element(b, at, stop), [body, algorithm] = children(b, outer), parts = children(b, body ?? outer)
  if (outer.tag !== 0x30 || body?.tag !== 0x30 || parts.length < 6) throw new FormatError('Not an X.509 certificate')
  let i = 0, version = 1
  if (parts[0].tag === 0xa0) { version = b[parts[0].end - 1] + 1; i = 1 }
  // `spots` holds [offset, length] of each value, so the protocol tree can point at the bytes.
  const [serial, , issuer, validity, subject, key] = parts.slice(i), spot = node => [node.at, node.end - node.at], inside = node => [node.start, node.end - node.start], out = { at, end: outer.end, version, serial: hex(b.subarray(serial.start, serial.end)).replace(/^00(?=.)/, ''), issuer: names(b, issuer), subject: names(b, subject), start: '', until: '', alternatives: [], authority: false, signature: '', key: '', selfIssued: false, spots: { serial: inside(serial), issuer: spot(issuer), subject: spot(subject), alternatives: [] } }
  const [from, to] = children(b, validity)
  if (from && to) { out.start = time(b, from); out.until = time(b, to); Object.assign(out.spots, { start: spot(from), until: spot(to) }) }
  out.selfIssued = out.issuer === out.subject
  const signed = algorithm && children(b, algorithm)[0]
  if (signed) { const id = oid(b, signed); out.signature = OIDS[id] ?? id; out.spots.signature = inside(signed) }
  if (key) {
    const [kind, bits] = children(b, key), id = kind ? oid(b, children(b, kind)[0]) : ''
    out.key = OIDS[id] ?? id
    if (bits) out.spots.key = [bits.start + 1, bits.end - bits.start - 1]
    const [modulus] = out.key === 'RSA' && bits ? children(b, element(b, bits.start + 1, bits.end)) : []
    if (modulus) out.key = `RSA ${(modulus.end - modulus.start - (b[modulus.start] === 0 ? 1 : 0)) * 8} bits`
  }
  const extensions = parts.find(part => part.tag === 0xa3)
  for (const extension of extensions ? children(b, element(b, extensions.start, extensions.end)) : []) {
    const items = children(b, extension), id = items[0] ? oid(b, items[0]) : '', value = items.at(-1)
    if (id === '2.5.29.17') out.alternatives = children(b, element(b, value.start, value.end)).map(item => (out.spots.alternatives.push(inside(item)), item.tag === 0x87 ? item.end - item.start === 4 ? ip4(b, item.start) : item.end - item.start === 16 ? ip6(b, item.start) : hex(b.subarray(item.start, item.end)) : latin1(b.subarray(item.start, item.end))))
    if (id === '2.5.29.19') { const flag = children(b, element(b, value.start, value.end))[0]; out.authority = flag?.tag === 1 && b[flag.start] !== 0 }
  }
  return out
}

/**
 * TLS as it can be read without keys: records, the hello messages with their fingerprints, and in TLS 1.2 the server's
 * certificates. Application data stays opaque. JA3 identifies software that builds the same hello, not a person or a program.
 */
import { FormatError, be16, be24, hex, latin1, need, slice } from '../bytes.js'
import { md5Hex } from '../hash.js'
import { hex16 } from './network-fields.js'
import { parseCertificate } from './network-x509.js'

export const VERSIONS = { 0x0300: 'SSL 3.0', 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3' }
const LABELS = { 0x0300: 'SSLv3', 0x0301: 'TLSv1', 0x0302: 'TLSv1.1', 0x0303: 'TLSv1.2', 0x0304: 'TLSv1.3' }
const RECORDS = { 20: 'Change Cipher Spec', 21: 'Alert', 22: 'Handshake', 23: 'Application Data' }
const MESSAGES = { 0: 'Hello Request', 1: 'Client Hello', 2: 'Server Hello', 4: 'New Session Ticket', 5: 'End of Early Data', 8: 'Encrypted Extensions', 11: 'Certificate', 12: 'Server Key Exchange', 13: 'Certificate Request', 14: 'Server Hello Done', 15: 'Certificate Verify', 16: 'Client Key Exchange', 20: 'Finished', 22: 'Certificate Status', 24: 'Key Update' }
const EXTENSIONS = { 0: 'server_name', 1: 'max_fragment_length', 5: 'status_request', 10: 'supported_groups', 11: 'ec_point_formats', 13: 'signature_algorithms', 14: 'use_srtp', 16: 'application_layer_protocol_negotiation', 17: 'status_request_v2', 18: 'signed_certificate_timestamp', 21: 'padding', 22: 'encrypt_then_mac', 23: 'extended_master_secret', 27: 'compress_certificate', 28: 'record_size_limit', 35: 'session_ticket', 41: 'pre_shared_key', 42: 'early_data', 43: 'supported_versions', 44: 'cookie', 45: 'psk_key_exchange_modes', 47: 'certificate_authorities', 49: 'post_handshake_auth', 50: 'signature_algorithms_cert', 51: 'key_share', 57: 'quic_transport_parameters', 13172: 'next_protocol_negotiation', 17513: 'application_settings', 17613: 'application_settings', 65037: 'encrypted_client_hello', 65281: 'renegotiation_info' }
const GROUPS = { 19: 'secp192r1', 21: 'secp224r1', 22: 'secp256k1', 23: 'secp256r1', 24: 'secp384r1', 25: 'secp521r1', 29: 'x25519', 30: 'x448', 256: 'ffdhe2048', 257: 'ffdhe3072', 258: 'ffdhe4096', 4588: 'X25519MLKEM768', 25497: 'X25519Kyber768Draft00' }
const SIGNATURES = { 0x0201: 'rsa_pkcs1_sha1', 0x0203: 'ecdsa_sha1', 0x0401: 'rsa_pkcs1_sha256', 0x0403: 'ecdsa_secp256r1_sha256', 0x0501: 'rsa_pkcs1_sha384', 0x0503: 'ecdsa_secp384r1_sha384', 0x0601: 'rsa_pkcs1_sha512', 0x0603: 'ecdsa_secp521r1_sha512', 0x0804: 'rsa_pss_rsae_sha256', 0x0805: 'rsa_pss_rsae_sha384', 0x0806: 'rsa_pss_rsae_sha512', 0x0807: 'ed25519', 0x0808: 'ed448' }
const ALERTS = { 0: 'Close Notify', 10: 'Unexpected Message', 20: 'Bad Record MAC', 22: 'Record Overflow', 40: 'Handshake Failure', 42: 'Bad Certificate', 43: 'Unsupported Certificate', 44: 'Certificate Revoked', 45: 'Certificate Expired', 46: 'Certificate Unknown', 47: 'Illegal Parameter', 48: 'Unknown CA', 49: 'Access Denied', 50: 'Decode Error', 51: 'Decrypt Error', 70: 'Protocol Version', 71: 'Insufficient Security', 80: 'Internal Error', 86: 'Inappropriate Fallback', 90: 'User Canceled', 109: 'Missing Extension', 110: 'Unsupported Extension', 112: 'Unrecognized Name', 116: 'Certificate Required', 120: 'No application Protocol' }
/** Names of the suites that current and recent software offers. Others are shown by number. */
const SUITES = Object.fromEntries(`0005 RSA_WITH_RC4_128_SHA|000a RSA_WITH_3DES_EDE_CBC_SHA|002f RSA_WITH_AES_128_CBC_SHA|0033 DHE_RSA_WITH_AES_128_CBC_SHA|0035 RSA_WITH_AES_256_CBC_SHA|0039 DHE_RSA_WITH_AES_256_CBC_SHA|003c RSA_WITH_AES_128_CBC_SHA256|003d RSA_WITH_AES_256_CBC_SHA256|0067 DHE_RSA_WITH_AES_128_CBC_SHA256|006b DHE_RSA_WITH_AES_256_CBC_SHA256
|009c RSA_WITH_AES_128_GCM_SHA256|009d RSA_WITH_AES_256_GCM_SHA384|009e DHE_RSA_WITH_AES_128_GCM_SHA256|009f DHE_RSA_WITH_AES_256_GCM_SHA384|00ff EMPTY_RENEGOTIATION_INFO_SCSV|1301 AES_128_GCM_SHA256|1302 AES_256_GCM_SHA384|1303 CHACHA20_POLY1305_SHA256|1304 AES_128_CCM_SHA256|1305 AES_128_CCM_8_SHA256|5600 FALLBACK_SCSV
|c008 ECDHE_ECDSA_WITH_3DES_EDE_CBC_SHA|c009 ECDHE_ECDSA_WITH_AES_128_CBC_SHA|c00a ECDHE_ECDSA_WITH_AES_256_CBC_SHA|c012 ECDHE_RSA_WITH_3DES_EDE_CBC_SHA|c013 ECDHE_RSA_WITH_AES_128_CBC_SHA|c014 ECDHE_RSA_WITH_AES_256_CBC_SHA|c023 ECDHE_ECDSA_WITH_AES_128_CBC_SHA256|c024 ECDHE_ECDSA_WITH_AES_256_CBC_SHA384|c027 ECDHE_RSA_WITH_AES_128_CBC_SHA256|c028 ECDHE_RSA_WITH_AES_256_CBC_SHA384
|c02b ECDHE_ECDSA_WITH_AES_128_GCM_SHA256|c02c ECDHE_ECDSA_WITH_AES_256_GCM_SHA384|c02f ECDHE_RSA_WITH_AES_128_GCM_SHA256|c030 ECDHE_RSA_WITH_AES_256_GCM_SHA384|c0ac ECDHE_ECDSA_WITH_AES_128_CCM|c0ad ECDHE_ECDSA_WITH_AES_256_CCM|cca8 ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256|cca9 ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256|ccaa DHE_RSA_WITH_CHACHA20_POLY1305_SHA256`.replace(/\n/g, '').split('|').map(row => [parseInt(row.slice(0, 4), 16), `TLS_${row.slice(5)}`]))
/** Random value that marks a Server Hello as a Hello Retry Request (RFC 8446 §4.1.3). */
const RETRY = 'cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c'

/** GREASE values (RFC 8701) are random filler that browsers add; fingerprints leave them out. */
const isGrease = value => (value & 0x0f0f) === 0x0a0a && value >> 8 === (value & 0xff)
export const suiteName = value => isGrease(value) ? 'Reserved (GREASE)' : SUITES[value] ?? 'Unknown'
const named = (table, value) => isGrease(value) ? 'Reserved (GREASE)' : table[value] ?? 'Unknown'
const words = (b, at, size) => Array.from({ length: size >> 1 }, (_, i) => be16(b, at + i * 2))
const plain = values => values.filter(value => !isGrease(value))
export const isRecord = (b, at) => at + 5 <= b.length && b[at] >= 20 && b[at] <= 23 && b[at + 1] === 3 && b[at + 2] <= 4 && be16(b, at + 3) > 0 && be16(b, at + 3) <= 16640

/** Client or server hello at `at` (the first byte after the message header). */
function hello(b, at, stop, client) {
  need(b, at, 35, 'TLS hello')
  const out = { client, at, version: be16(b, at), random: hex(slice(b, at + 2, 32)), sessionAt: at + 34, sessionSize: b[at + 34], suites: [], extensions: [], sni: '', alpn: [], versions: [], groups: [], formats: [], signatures: [], shares: [], chosen: 0 }
  let o = at + 35 + out.sessionSize
  if (client) { const size = be16(b, o); need(b, o + 2, size, 'cipher suites'); Object.assign(out, { suitesAt: o + 2, suites: words(b, o + 2, size) }); o += 2 + size; out.compressionAt = o; o += 1 + b[o] } else { out.suitesAt = o; out.suites = [be16(b, o)]; out.compressionAt = o + 2; o += 3 }
  if (o + 2 > stop) return finish(out)
  out.extensionsAt = o
  const end = Math.min(stop, o + 2 + be16(b, o))
  for (o += 2; o + 4 <= end;) {
    const type = be16(b, o), size = be16(b, o + 2), body = o + 4
    if (body + size > end) throw new FormatError(`The TLS extension at offset ${o} runs past the hello message`)
    out.extensions.push({ type, at: o, size })
    if (type === 0 && size > 5) { const count = be16(b, body + 3); if (count <= size - 5) { out.sni = latin1(b.subarray(body + 5, body + 5 + count)); out.sniAt = body + 5 } }
    else if (type === 10 && size > 2) out.groups = words(b, body + 2, size - 2)
    else if (type === 11 && size > 1) out.formats = [...b.subarray(body + 1, body + size)]
    else if (type === 13 && size > 2) out.signatures = words(b, body + 2, size - 2)
    else if (type === 16) for (let p = body + 2; p < body + size; p += b[p] + 1) out.alpn.push(latin1(b.subarray(p + 1, Math.min(body + size, p + 1 + b[p]))))
    else if (type === 43) { if (client) out.versions = words(b, body + 1, size - 1); else if (size === 2) out.chosen = be16(b, body) }
    else if (type === 51) { if (client) for (let p = body + 2; p + 4 <= body + size; p += 4 + be16(b, p + 2)) out.shares.push({ group: be16(b, p), at: p }); else if (size >= 2) out.shares = [{ group: be16(b, body), at: body }] }
    o = body + size
  }
  return finish(out)
}
function finish(out) {
  const list = values => plain(values).join('-')
  out.ja3String = out.client ? `${out.version},${list(out.suites)},${list(out.extensions.map(item => item.type))},${list(out.groups)},${out.formats.join('-')}` : `${out.version},${out.suites[0]},${out.extensions.map(item => item.type).join('-')}`
  out.ja3 = md5Hex(new TextEncoder().encode(out.ja3String))
  out.retry = !out.client && out.random === RETRY
  return out
}

/** One complete handshake message; a body that cannot be read keeps its type and says why. */
function handshake(b, at, end) {
  const type = b[at], message = { type, at, end, size: end - at - 4, name: MESSAGES[type] ?? `Handshake type ${type}` }
  try {
    if (type === 1 || type === 2) { message.hello = hello(b, at + 4, end, type === 1); if (message.hello.retry) message.name = 'Hello Retry Request' }
    if (type === 11) {
      message.certificates = []
      const stop = Math.min(end, at + 7 + be24(b, at + 4))
      for (let o = at + 7; o + 3 <= stop && message.certificates.length < 20;) { const size = be24(b, o); if (o + 3 + size > stop) break; const item = { at: o + 3, size, data: b.slice(o + 3, o + 3 + size) }; try { item.info = parseCertificate(item.data) } catch (error) { if (!(error instanceof FormatError)) throw error; item.problem = error.message } message.certificates.push(item); o += 3 + size }
    }
  } catch (error) { if (!(error instanceof FormatError)) throw error; message.problem = error.message }
  return message
}

/** Reads the records of one direction. Returns `{ records, messages, stopped }`; offsets are positions in the direction. */
function readSide(side, way) {
  const { data } = side, records = [], messages = []
  let at = 0, sealed = false, pending = null, stopped = ''
  while (at + 5 <= data.length) {
    if (side.missing(at, at + 5) || !isRecord(data, at)) {
      // After a hole, a later segment that starts with a record header is a place to go on.
      const next = side.resume(at, start => isRecord(data, start))
      stopped = stopped || (side.missing(at, data.length) ? 'Records after a missing segment may not be listed' : 'Data that is not a TLS record follows')
      if (!next || !side.holes.some(([start]) => start < next.at)) break
      at = next.at; pending = null; continue
    }
    const type = data[at], end = at + 5 + be16(data, at + 3), record = { way, type, version: be16(data, at + 1), from: at, to: Math.min(end, data.length), size: end - at - 5, missing: side.missing(at, end) + Math.max(0, end - data.length), sealed, messages: [], names: [] }
    records.push(record)
    if (record.missing) { pending = null } else if (type === 20) { sealed = true; pending = null } else if (type === 22 && !sealed) {
      // A handshake message can span records, so the payloads are joined first. Offsets then refer to that joined message.
      const joined = pending !== null, b = joined ? new Uint8Array(pending.length + record.size) : data
      if (joined) { b.set(pending); b.set(data.subarray(at + 5, end), pending.length) }
      let o = joined ? 0 : at + 5
      const stop = joined ? b.length : end
      pending = null
      while (o < stop) {
        if (o + 4 > stop || o + 4 + be24(b, o + 1) > stop) { if (o + 4 <= stop && !MESSAGES[b[o]]) { record.names.push('Encrypted Handshake Message'); break } pending = b.slice(o, stop); if (pending.length > 1 << 20) pending = null; break }
        const message = handshake(b, o, o + 4 + be24(b, o + 1))
        Object.assign(message, { record, buffer: joined ? b : null }); record.messages.push(message); messages.push(message); record.names.push(message.name); o = message.end
      }
    }
    at = end
  }
  return { records, messages, stopped }
}

/** The TLS session of a stream, or null when neither direction starts with a TLS record. */
export function parseTls(stream) {
  const starts = stream.sides.map(side => isRecord(side.data, 0) && !side.missing(0, 5) && (side.data[0] === 22 || isRecord(side.data, 5 + be16(side.data, 3)) || side.data.length === 5 + be16(side.data, 3)))
  if (!starts.some(Boolean)) return null
  const sides = stream.sides.map((side, way) => readSide(side, way)), messages = sides.flatMap(item => item.messages)
  const offer = messages.find(message => message.hello?.client), answer = messages.find(message => message.hello && !message.hello.client && !message.hello.retry), retry = messages.some(message => message.hello?.retry)
  const records = sides.flatMap(item => item.records)
  if (offer && stream.assumed) stream.client = offer.record.way
  const version = answer ? answer.hello.chosen || answer.hello.version : 0
  return {
    stream, records, messages, offer, answer, retry, version, label: LABELS[version || (offer?.hello.versions.length ? Math.max(...plain(offer.hello.versions)) : records.reduce((high, record) => Math.max(high, record.version), 0))] ?? 'TLS',
    certificates: messages.filter(message => message.type === 11).flatMap(message => message.certificates ?? []), stopped: sides.map(item => item.stopped).find(Boolean) ?? '',
  }
}

export function recordNames(record, b) {
  if (record.type === 22) return record.names.length ? record.names.map((name, i) => record.messages[i]?.hello?.sni ? `${name} (SNI=${record.messages[i].hello.sni})` : name) : record.sealed ? ['Encrypted Handshake Message'] : ['Handshake message fragment']
  if (record.type === 21) return record.sealed || record.size !== 2 ? ['Encrypted Alert'] : [`Alert (Level: ${b[record.from + 5] === 2 ? 'Fatal' : 'Warning'}, Description: ${ALERTS[b[record.from + 6]] ?? b[record.from + 6]})`]
  return [RECORDS[record.type]]
}

// -- protocol tree ------------------------------------------------------------------------------
function extensionFields(node, h, { type, at }, add) {
  const body = at + 4, list = (key, title, values, table, from) => values.forEach((value, i) => add(node, key, title, `${named(table, value)} (${hex16(value)})`, from + i * 2, 2))
  if (type === 0 && h.sni) add(node, 'tls.handshake.extensions_server_name', 'Server Name', h.sni, h.sniAt, h.sni.length)
  else if (type === 10) list('tls.handshake.extensions_supported_group', 'Supported Group', h.groups, GROUPS, body + 2)
  else if (type === 11) h.formats.forEach((value, i) => add(node, 'tls.handshake.extensions_ec_point_format', 'EC point format', value === 0 ? 'uncompressed (0)' : value, body + 1 + i, 1))
  else if (type === 13) list('tls.handshake.sig_hash_alg', 'Signature Algorithm', h.signatures, SIGNATURES, body + 2)
  else if (type === 16) { let o = body + 2; for (const value of h.alpn) { add(node, 'tls.handshake.extensions_alpn_str', 'ALPN Next Protocol', value, o + 1, value.length); o += value.length + 1 } }
  else if (type === 43) { if (h.client) list('tls.handshake.extensions.supported_version', 'Supported Version', h.versions, VERSIONS, body + 1); else add(node, 'tls.handshake.extensions.supported_version', 'Supported Version', `${named(VERSIONS, h.chosen)} (${hex16(h.chosen)})`, body, 2) }
  else if (type === 51) for (const { group, at: o } of h.shares) add(node, 'tls.handshake.extensions_key_share_group', 'Group', `${named(GROUPS, group)} (${group})`, o, 2)
}
const summary = (h, { type, size }) => `${named(EXTENSIONS, type)} (len=${size})${type === 0 && h.sni ? ` name=${h.sni}` : type === 43 ? ` ${plain(h.client ? h.versions : [h.chosen]).map(value => VERSIONS[value] ?? hex16(value)).join(', ')}` : type === 51 ? ` ${plain(h.shares.map(share => share.group)).map(value => GROUPS[value] ?? value).join(', ')}` : ''}`
function describeMessage(parent, message, b, shift) {
  const add = (node, key, title, value, at, size) => node.add(key, title, value, at + shift, size), { at, end, hello: h } = message
  const node = add(parent, 'tls.handshake', 'Handshake Protocol', message.name, at, end - at)
  add(node, 'tls.handshake.type', 'Handshake Type', `${MESSAGES[message.type] ?? 'Unknown'} (${message.type})`, at, 1); add(node, 'tls.handshake.length', 'Length', message.size, at + 1, 3)
  if (message.problem) add(node, '', 'Not decoded', message.problem, at, end - at)
  if (h) {
    add(node, 'tls.handshake.version', 'Version', `${named(VERSIONS, h.version)} (${hex16(h.version)})`, h.at, 2); add(node, 'tls.handshake.random', 'Random', h.random, h.at + 2, 32)
    add(node, 'tls.handshake.session_id_length', 'Session ID Length', h.sessionSize, h.sessionAt, 1)
    if (h.sessionSize) add(node, 'tls.handshake.session_id', 'Session ID', hex(b.subarray(h.sessionAt + 1, h.sessionAt + 1 + h.sessionSize)), h.sessionAt + 1, h.sessionSize)
    const list = h.client ? add(node, 'tls.handshake.ciphersuites', `Cipher Suites (${h.suites.length} suites)`, '', h.suitesAt, h.suites.length * 2) : node
    h.suites.forEach((value, i) => add(list, 'tls.handshake.ciphersuite', 'Cipher Suite', `${suiteName(value)} (${hex16(value)})`, h.suitesAt + i * 2, 2))
    if (h.extensionsAt) add(node, 'tls.handshake.extensions_length', 'Extensions Length', be16(b, h.extensionsAt), h.extensionsAt, 2)
    for (const extension of h.extensions) {
      const item = add(node, 'tls.handshake.extension', 'Extension', summary(h, extension), extension.at, extension.size + 4)
      add(item, 'tls.handshake.extension.type', 'Type', `${named(EXTENSIONS, extension.type)} (${extension.type})`, extension.at, 2); add(item, 'tls.handshake.extension.len', 'Length', extension.size, extension.at + 2, 2)
      extensionFields(item, h, extension, add)
    }
    add(node, h.client ? 'tls.handshake.ja3_full' : 'tls.handshake.ja3s_full', h.client ? 'JA3 Fullstring' : 'JA3S Fullstring', h.ja3String, end, 0); add(node, h.client ? 'tls.handshake.ja3' : 'tls.handshake.ja3s', h.client ? 'JA3' : 'JA3S', h.ja3, end, 0)
  }
  for (const item of message.certificates ?? []) {
    const field = add(node, 'tls.handshake.certificate', 'Certificate', `${item.size} bytes`, item.at, item.size)
    if (item.problem) { add(field, '', 'Not decoded', item.problem, item.at, item.size); continue }
    for (const [key, title, value, spot] of certificateFacts(item.info)) if (value) add(field, key, title, value, item.at + (spot?.[0] ?? 0), spot?.[1] ?? 0)
  }
}
const certificateFacts = ({ spots, ...info }) => [
  ['x509af.subject', 'Subject', info.subject, spots.subject], ['x509af.issuer', 'Issuer', info.issuer, spots.issuer], ['x509af.notBefore', 'Valid from', info.start, spots.start], ['x509af.notAfter', 'Valid until', info.until, spots.until],
  ...info.alternatives.map((value, i) => ['x509ce.dNSName', 'Alternative name', value, spots.alternatives[i]]), ['x509af.serialNumber', 'Serial number', info.serial, spots.serial], ['x509af.subjectPublicKey', 'Public key', info.key, spots.key], ['x509af.algorithm.id', 'Signature algorithm', `${info.signature} (the signature was not verified)`, spots.signature],
]

export function describeRecord(node, session, record, b, shift, buffers) {
  const { from, to, type, version } = record, add = (key, title, value, at, size) => node.add(key, title, value, at + shift, size), names = recordNames(record, b)
  const title = type === 23 ? 'Application Data Protocol' : `${RECORDS[type]} Protocol`, item = add('tls.record', `${session.label} Record Layer`, `${title}: ${record.names.length > 1 ? 'Multiple Handshake Messages' : names[0].replace(/ \(SNI=.*\)$/, '')}`, from, to - from)
  // TLS 1.3 writes "application data" in front of every encrypted record, whatever is inside.
  const opaque = type === 23 && session.version === 0x0304
  item.add(opaque ? 'tls.record.opaque_type' : 'tls.record.content_type', opaque ? 'Opaque Type' : 'Content Type', `${RECORDS[type]} (${type})`, from + shift, 1); item.add('tls.record.version', 'Version', `${named(VERSIONS, version)} (${hex16(version)})`, from + 1 + shift, 2); item.add('tls.record.length', 'Length', record.size, from + 3 + shift, 2)
  if (type === 21 && names[0].startsWith('Alert')) { const [, level, reason] = /^Alert \(Level: (.*), Description: (.*)\)$/.exec(names[0]); item.add('tls.alert_message.level', 'Level', `${level} (${b[from + 5]})`, from + 5 + shift, 1); item.add('tls.alert_message.desc', 'Description', `${reason} (${b[from + 6]})`, from + 6 + shift, 1) }
  if (record.missing) item.add('', 'Incomplete', `${record.missing} bytes of this record are not in the capture`, from + shift, to - from)
  for (const message of record.messages) {
    // A message that began in an earlier record is shown from its own joined bytes.
    if (message.buffer) { const layer = buffers.open('tls.handshake', `Handshake message joined from several records: ${message.name}`, message.buffer.subarray(message.at, message.end)); describeMessage(layer, message, message.buffer, -message.at) } else describeMessage(item, message, b, shift)
  }
  if (type === 23) item.add('tls.app_data', 'Encrypted Application Data', `${record.size} bytes, not readable without the session keys`, from + 5 + shift, to - from - 5)
}

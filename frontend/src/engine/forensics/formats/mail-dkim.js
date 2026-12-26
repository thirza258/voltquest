/**
 * DKIM verification (RFC 6376, rsa-sha256) without network access. The body hash can be checked from the message alone.
 * The signature needs the signer's public key, which the learner supplies as the text of the DNS record.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { FormatError, encode, equal, slice } from '../bytes.js'
import { fromBase64, toBase64 } from '../decode.js'
import { parseHeaders } from './mail-mime.js'

export const tagList = value => Object.fromEntries(String(value).split(';').flatMap(item => { const at = item.indexOf('='); return at > 0 ? [[item.slice(0, at).trim(), item.slice(at + 1).replace(/\s+/g, '')]] : [] }))

/** Message body with CRLF line ends in the requested canonical form. One character stands for one byte. */
function canonicalBody(source, relaxed) {
  let body = source.replace(/\r?\n/g, '\r\n')
  if (relaxed) body = body.split('\r\n').map(line => line.replace(/[ \t]+/g, ' ').replace(/ $/, '')).join('\r\n')
  body = body.replace(/(?:\r\n)+$/, '')
  return body === '' ? (relaxed ? '' : '\r\n') : `${body}\r\n`
}
/** One character per byte with the same value, so that canonical text can be turned back into bytes. */
const binary = bytes => { let out = ''; for (let at = 0; at < bytes.length; at += 8192) out += String.fromCharCode(...bytes.subarray(at, at + 8192)); return out }
const toBytes = value => Uint8Array.from(value, char => char.charCodeAt(0))
const canonicalHeader = (raw, relaxed) => {
  if (!relaxed) return raw
  const colon = raw.indexOf(':')
  return `${raw.slice(0, colon).trimEnd().toLowerCase()}:${raw.slice(colon + 1).replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim()}`
}

function derItem(b, at) {
  let size = slice(b, at + 1, 1)[0], start = at + 2
  if (size & 0x80) { const count = size & 0x7f; if (count < 1 || count > 3) throw new FormatError('Unsupported DER length'); size = 0; for (const byte of slice(b, start, count)) size = size * 256 + byte; start += count }
  return { tag: b[at], body: slice(b, start, size, 'DER element'), next: start + size }
}
const toBig = bytes => bytes.reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n)
/** Modulus and exponent of a SubjectPublicKeyInfo with an RSA key. */
function rsaKey(info) {
  const outer = derItem(info, 0), algorithm = derItem(outer.body, 0), bits = derItem(outer.body, algorithm.next)
  if (outer.tag !== 0x30 || bits.tag !== 3) throw new FormatError('The record does not hold a public key')
  const key = derItem(bits.body, 1), modulus = derItem(key.body, 0), exponent = derItem(key.body, modulus.next)
  return { n: toBig(modulus.body), e: toBig(exponent.body), bits: modulus.body.length * 8 - (modulus.body[0] === 0 ? 8 : 0) }
}
function power(base, exponent, modulus) {
  let result = 1n, factor = base % modulus
  for (let e = exponent; e > 0n; e >>= 1n) { if (e & 1n) result = result * factor % modulus; factor = factor * factor % modulus }
  return result
}
const DIGEST_INFO = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20]

/** The record text inside pasted text or a zone file: the entry for `dnsName` when it is named, else the first one. */
function findRecord(source, dnsName) {
  const named = dnsName ? source.toLowerCase().indexOf(dnsName.toLowerCase()) : -1, start = source.slice(Math.max(0, named)).search(/v=DKIM1/i)
  if (start < 0) return source.replace(/"/g, '')
  const rest = source.slice(Math.max(0, named) + start), quoted = source[Math.max(0, named) + start - 1] === '"'
  return quoted ? (/^[^"]*"(?:\s*"[^"]*")*/.exec(rest)?.[0] ?? rest).replace(/"\s*"|"/g, '') : rest.split(/\r?\n/)[0]
}

/** Checks every DKIM-Signature field. `record` is the text of the DNS TXT record, or empty. */
export function checkDkim(bytes, record = '') {
  const { headers, bodyAt } = parseHeaders(bytes)
  return headers.filter(item => item.name.toLowerCase() === 'dkim-signature').map(field => {
    const tags = tagList(field.value), [headerForm = 'simple', bodyForm = 'simple'] = (tags.c ?? 'simple/simple').split('/')
    const result = { n: field.n, domain: tags.d ?? '', selector: tags.s ?? '', algorithm: tags.a ?? '', signedHeaders: (tags.h ?? '').split(':').filter(Boolean), signedAt: tags.t ? Number(tags.t) : null, dnsName: tags.s && tags.d ? `${tags.s}._domainkey.${tags.d}` : '', bodyHash: { expected: tags.bh ?? '', actual: '', ok: null }, signature: 'not checked', reason: '' }
    if (tags.a !== 'rsa-sha256') return { ...result, reason: `Algorithm ${tags.a ?? 'unknown'} is not supported here` }
    const body = canonicalBody(binary(bytes.subarray(bodyAt)), bodyForm === 'relaxed')
    result.bodyHash.actual = toBase64(sha256(toBytes(tags.l ? body.slice(0, Number(tags.l)) : body)))
    result.bodyHash.ok = result.bodyHash.actual === result.bodyHash.expected
    if (!record.trim()) return { ...result, reason: 'The public key from DNS is needed to check the signature' }
    try {
      const key = tagList(findRecord(record, result.dnsName))
      if (!key.p) throw new FormatError(key.p === '' ? 'The record has an empty key: the signer revoked it' : 'The record has no p= value')
      const { n, e, bits } = rsaKey(fromBase64(key.p)), size = Math.ceil(bits / 8)
      // RFC 6376 5.4.2: repeated names in h= take instances from the bottom of the header block upwards.
      const used = new Map(), relaxed = headerForm === 'relaxed'
      const chosen = result.signedHeaders.flatMap(name => { const all = headers.filter(item => item.name.toLowerCase() === name.toLowerCase()), taken = used.get(name) ?? 0; used.set(name, taken + 1); const item = all[all.length - 1 - taken]; return item ? [`${canonicalHeader(item.raw, relaxed)}\r\n`] : [] })
      const own = canonicalHeader(field.raw.replace(/([;\s]b=)[^;]*/, '$1'), relaxed)
      const digest = sha256(encode(chosen.join('') + own)), signature = fromBase64(tags.b ?? '')
      let value = power(toBig(signature), e, n)
      const block = new Uint8Array(size)
      for (let i = size - 1; i >= 0; i--) { block[i] = Number(value & 255n); value >>= 8n }
      const expected = Uint8Array.from([0, 1, ...new Array(size - DIGEST_INFO.length - 35).fill(255), 0, ...DIGEST_INFO, ...digest])
      result.signature = equal(block, expected) ? 'valid' : 'invalid'
      result.reason = result.signature === 'valid' ? (result.bodyHash.ok ? '' : 'The signature fits the header, but the body was changed') : 'The key does not fit, or a signed header field was changed'
      result.keyBits = bits
    } catch (error) { result.reason = error instanceof FormatError ? error.message : 'The key record could not be read' }
    return result
  })
}

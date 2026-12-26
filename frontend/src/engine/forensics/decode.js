/** Small, repeatable data transformations for the decoder panel. Input and output are text; steps run in order. */
import { FormatError, encode, hex, latin1, text, text16, unhex } from './bytes.js'
import { gunzip, inflateZlib } from './inflate.js'
import { LIMITS } from './limits.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = Object.fromEntries([...ALPHABET].map((char, index) => [char, index]))

/** RFC 4648 Base64, standard or URL-safe alphabet, padding optional, whitespace ignored. */
export function fromBase64(value) {
  const clean = String(value).replace(/\s/g, '').replaceAll('-', '+').replaceAll('_', '/').replace(/=+$/, '')
  if (/[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1) throw new FormatError('This is not valid Base64 text')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0, count = 0, at = 0
  for (const char of clean) { bits = ((bits << 6) | LOOKUP[char]) & 0xffffff; count += 6; if (count >= 8) { count -= 8; out[at++] = (bits >> count) & 255 } }
  return out
}
export function toBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + (i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? ALPHABET[n & 63] : '=')
  }
  return out
}
export const fromPercent = value => text(Uint8Array.from([...String(value).replaceAll('+', ' ').matchAll(/%([0-9a-f]{2})|([\s\S])/gi)].flatMap(([, code, char]) => code ? [parseInt(code, 16)] : [...encode(char)])))
export const fromQuotedPrintable = value => Uint8Array.from([...String(value).replace(/=\r?\n/g, '').matchAll(/=([0-9a-f]{2})|([\s\S])/gi)].flatMap(([, code, char]) => code ? [parseInt(code, 16)] : [...encode(char)]))
const rot13 = value => value.replace(/[a-z]/gi, char => { const base = char <= 'Z' ? 65 : 97; return String.fromCharCode(((char.charCodeAt(0) - base + 13) % 26) + base) })

/** Intermediate results are bytes, so binary steps can be chained; the final result is shown as text or hex. */
export const DECODERS = [
  { id: 'base64', label: 'From Base64', run: bytes => fromBase64(latin1(bytes)) },
  { id: 'hex', label: 'From hexadecimal', run: bytes => unhex(latin1(bytes)) },
  { id: 'url', label: 'URL decode', run: bytes => encode(fromPercent(text(bytes))) },
  { id: 'quoted-printable', label: 'From quoted-printable', run: bytes => fromQuotedPrintable(latin1(bytes)) },
  { id: 'utf16', label: 'UTF-16LE to text', run: bytes => encode(text16(bytes)) },
  { id: 'gzip', label: 'Decompress gzip', run: bytes => gunzip(bytes).data },
  { id: 'zlib', label: 'Decompress zlib', run: bytes => inflateZlib(bytes).data },
  { id: 'rot13', label: 'ROT13', run: bytes => encode(rot13(text(bytes))) },
  { id: 'reverse', label: 'Reverse bytes', run: bytes => Uint8Array.from(bytes).reverse() },
  { id: 'xor', label: 'XOR with a key', keyed: true, run: (bytes, key) => { const mask = unhex(key ?? ''); if (!mask.length) throw new FormatError('The XOR key is empty'); return bytes.map((byte, i) => byte ^ mask[i % mask.length]) } },
]
export function decodeBytes(input, steps) {
  let bytes = typeof input === 'string' ? encode(input.trim()) : input
  if (bytes.length > LIMITS.textBytes) throw new FormatError('The input is too long for this panel')
  for (const entry of steps) {
    // A step with a parameter is written as { id: 'xor', key: '4b 1e 92 07' }.
    const { id, key } = typeof entry === 'string' ? { id: entry } : entry, step = DECODERS.find(item => item.id === id)
    if (!step) throw new FormatError(`Unknown step ${id}`)
    bytes = step.run(bytes, key)
  }
  return bytes
}
/** Text when the result is readable, otherwise spaced hex. */
export function decodeSteps(input, steps) {
  const bytes = decodeBytes(input, steps)
  const readable = bytes.every(byte => byte >= 0x20 || byte === 9 || byte === 10 || byte === 13)
  return readable ? text(bytes) : hex(bytes).replace(/(..)(?=.)/g, '$1 ')
}

/**
 * Byte helpers shared by the cryptography engine: hex, UTF-8 and Base64 conversion, XOR, bit counts
 * and a constant-time comparison. Plain JavaScript; runs in browsers, workers and Node.
 */

const HEX_DIGITS = '0123456789abcdef'
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** @param {string} hex @returns {Uint8Array} */
export function hexToBytes(hex) {
  const clean = String(hex).replace(/\s+/g, '').toLowerCase()
  if (!/^(?:[0-9a-f]{2})*$/.test(clean)) throw new Error('Hex must contain pairs of the digits 0-9 and a-f.')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(2 * i, 2 * i + 2), 16)
  return out
}

/** @param {ArrayLike<number>} bytes @returns {string} lowercase hex */
export function bytesToHex(bytes) {
  let out = ''
  for (const byte of bytes) out += HEX_DIGITS[byte >> 4] + HEX_DIGITS[byte & 15]
  return out
}

export const isHex = text => /^(?:[0-9a-fA-F]{2})*$/.test(String(text).replace(/\s+/g, ''))

/** @param {string} text @returns {Uint8Array} UTF-8 bytes */
export const utf8 = text => new TextEncoder().encode(String(text))

/** @param {Uint8Array} bytes @returns {string} */
export const fromUtf8 = bytes => new TextDecoder().decode(bytes)

/** @param {ArrayLike<number>} bytes @returns {string} standard Base64 with padding */
export function toBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2]
    const chunk = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += BASE64[(chunk >> 18) & 63] + BASE64[(chunk >> 12) & 63]
    out += b === undefined ? '=' : BASE64[(chunk >> 6) & 63]
    out += c === undefined ? '=' : BASE64[chunk & 63]
  }
  return out
}

/** @param {string} text standard Base64 @returns {Uint8Array} */
export function fromBase64(text) {
  const clean = String(text).replace(/\s+/g, '')
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(clean)) throw new Error('Not valid Base64.')
  const bytes = []
  for (let i = 0; i < clean.length; i += 4) {
    const values = [...clean.slice(i, i + 4)].map(char => (char === '=' ? 0 : BASE64.indexOf(char)))
    const chunk = (values[0] << 18) | (values[1] << 12) | (values[2] << 6) | values[3]
    bytes.push((chunk >> 16) & 255)
    if (clean[i + 2] !== '=') bytes.push((chunk >> 8) & 255)
    if (clean[i + 3] !== '=') bytes.push(chunk & 255)
  }
  return Uint8Array.from(bytes)
}

/** XOR of two equal-length byte arrays. */
export function xorBytes(a, b) {
  if (a.length !== b.length) throw new Error('XOR needs inputs of the same length.')
  return Uint8Array.from(a, (byte, i) => byte ^ b[i])
}

/** @param {...ArrayLike<number>} parts @returns {Uint8Array} */
export function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { out.set(part, offset); offset += part.length }
  return out
}

/**
 * Compares two byte arrays in time that depends only on their lengths, never on where they first
 * differ (the pattern MAC verification needs).
 */
export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export function popcount(byte) {
  let n = byte - ((byte >> 1) & 0x55)
  n = (n & 0x33) + ((n >> 2) & 0x33)
  return (n + (n >> 4)) & 0x0f
}

/** Number of differing bits between two equal-length byte arrays. */
export function hammingDistance(a, b) {
  if (a.length !== b.length) throw new Error('Compare inputs of the same length.')
  let total = 0
  for (let i = 0; i < a.length; i++) total += popcount(a[i] ^ b[i])
  return total
}

/** Bits of a byte array, most significant bit of byte 0 first. */
export function bitsOf(bytes) {
  const bits = []
  for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) bits.push((byte >> bit) & 1)
  return bits
}

/** Copy of `bytes` with bit `index` flipped (bit 0 = most significant bit of byte 0). */
export function flipBit(bytes, index) {
  if (!Number.isInteger(index) || index < 0 || index >= bytes.length * 8) throw new Error(`Bit index must be 0-${bytes.length * 8 - 1}.`)
  const copy = Uint8Array.from(bytes)
  copy[index >> 3] ^= 0x80 >> (index & 7)
  return copy
}

/** Cryptographically secure random bytes from the platform (Web Crypto). */
export function randomBytes(length, source = globalThis.crypto) {
  if (!source?.getRandomValues) throw new Error('This environment has no cryptographically secure random generator.')
  const out = new Uint8Array(length)
  for (let offset = 0; offset < length; offset += 65536) source.getRandomValues(out.subarray(offset, Math.min(length, offset + 65536)))
  return out
}

/** Printable view of bytes: ASCII where printable, otherwise a middle dot. */
export const printable = bytes => Array.from(bytes, byte => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '·')).join('')

// Reference solution: HMAC-SHA-256 (RFC 2104 / FIPS 198-1) with Web Crypto, checked on RFC 4231 vectors.
const HEX_PAIRS = /^(?:[0-9a-fA-F]{2})*$/

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return bytes
}

function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function hmacSha256Hex(keyHex, messageHex) {
  if (typeof keyHex !== 'string' || typeof messageHex !== 'string') return null
  if (!HEX_PAIRS.test(keyHex) || !HEX_PAIRS.test(messageHex) || keyHex.length === 0) return null
  const key = await crypto.subtle.importKey('raw', hexToBytes(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const tag = await crypto.subtle.sign('HMAC', key, hexToBytes(messageHex))
  return bytesToHex(tag)
}

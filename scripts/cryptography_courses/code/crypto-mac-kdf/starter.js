// Guided mode: HMAC-SHA-256 with Web Crypto (RFC 2104 / FIPS 198-1), tested on RFC 4231 vectors.
// The two helpers are complete. Fill in the TODOs in hmacSha256Hex.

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
  // TODO 1: return null unless both strings are whole hex byte pairs (/^(?:[0-9a-fA-F]{2})*$/)
  //         and the key is not empty (Web Crypto refuses a zero-length HMAC key).

  // TODO 2: import the key bytes:
  //         crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])

  // TODO 3: sign the message bytes with crypto.subtle.sign('HMAC', key, bytes)
  //         and return bytesToHex(result).
  return null
}

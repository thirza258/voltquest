// Guided mode: HKDF-Expand-Label from TLS 1.3 (RFC 9846 §7.1) with Web Crypto HMAC-SHA-256.
// The input checks and the hex helpers are done. Complete TODO 1 and TODO 2.
async function hkdfExpandLabel(secretHex, label, contextHex, length) {
  const isHex = value => typeof value === 'string' && /^(?:[0-9a-fA-F]{2})*$/.test(value)
  if (!isHex(secretHex) || secretHex.length === 0 || !isHex(contextHex)) return null
  if (!Number.isInteger(length) || length < 1 || length > 255 * 32) return null
  const hexToBytes = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16))
  const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const context = hexToBytes(contextHex)
  const fullLabel = new TextEncoder().encode('tls13 ' + label)
  if (context.length > 255 || fullLabel.length > 255) return null

  // TODO 1: build HkdfLabel as a Uint8Array:
  //   2 bytes `length` (big-endian) ‖ 1 byte fullLabel.length ‖ fullLabel ‖ 1 byte context.length ‖ context
  const info = new Uint8Array(0)

  const key = await crypto.subtle.importKey('raw', hexToBytes(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const output = new Uint8Array(length)
  // TODO 2: HKDF-Expand. For counter = 1, 2, …: T = HMAC(key, previousT ‖ info ‖ counter) with
  //   crypto.subtle.sign('HMAC', key, data); copy T into `output` until `length` bytes are filled.
  return toHex(output)
}

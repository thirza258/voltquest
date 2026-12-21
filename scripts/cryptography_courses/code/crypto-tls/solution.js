// HKDF-Expand-Label from TLS 1.3 (RFC 9846 §7.1), built on Web Crypto HMAC-SHA-256.
// HkdfLabel = uint16 length ‖ uint8 len("tls13 " + label) ‖ "tls13 " + label ‖ uint8 len(context) ‖ context
// HKDF-Expand (RFC 5869 §2.3): T(i) = HMAC(secret, T(i-1) ‖ info ‖ i), output = first `length` bytes of T(1) ‖ T(2) ‖ …
async function hkdfExpandLabel(secretHex, label, contextHex, length) {
  const isHex = value => typeof value === 'string' && /^(?:[0-9a-fA-F]{2})*$/.test(value)
  if (!isHex(secretHex) || secretHex.length === 0 || !isHex(contextHex)) return null
  if (!Number.isInteger(length) || length < 1 || length > 255 * 32) return null
  const hexToBytes = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16))
  const context = hexToBytes(contextHex)
  const fullLabel = new TextEncoder().encode('tls13 ' + label)
  if (context.length > 255 || fullLabel.length > 255) return null

  const info = new Uint8Array(4 + fullLabel.length + context.length)
  info[0] = length >> 8
  info[1] = length & 0xff
  info[2] = fullLabel.length
  info.set(fullLabel, 3)
  info[3 + fullLabel.length] = context.length
  info.set(context, 4 + fullLabel.length)

  const key = await crypto.subtle.importKey('raw', hexToBytes(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const output = new Uint8Array(length)
  let previous = new Uint8Array(0)
  for (let counter = 1, offset = 0; offset < length; counter += 1, offset += 32) {
    const block = new Uint8Array(previous.length + info.length + 1)
    block.set(previous, 0)
    block.set(info, previous.length)
    block[block.length - 1] = counter
    previous = new Uint8Array(await crypto.subtle.sign('HMAC', key, block))
    output.set(previous.subarray(0, Math.min(32, length - offset)), offset)
  }
  return Array.from(output, byte => byte.toString(16).padStart(2, '0')).join('')
}

// Verify an Ed25519 signature (RFC 8032) with Web Crypto. All arguments are hex strings.
function hexToBytes(hex) {
  if (typeof hex !== 'string' || !/^([0-9a-fA-F]{2})*$/.test(hex)) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return bytes
}

async function verifyEd25519(publicKeyHex, messageHex, signatureHex) {
  const publicKey = hexToBytes(publicKeyHex), message = hexToBytes(messageHex), signature = hexToBytes(signatureHex)
  if (!publicKey || !message || !signature) return false
  if (publicKey.length !== 32 || signature.length !== 64) return false
  try {
    const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify'])
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, message)
  } catch {
    return false // a malformed key or signature is simply not a valid signature
  }
}

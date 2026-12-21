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
  // TODO: return false unless the public key has 32 bytes and the signature 64 bytes.

  // TODO: import the key with crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify']).
  // TODO: return the result of crypto.subtle.verify({ name: 'Ed25519' }, key, signature, message).
  // TODO: any error (for example an invalid key encoding) must give false, never an exception.
  return false
}

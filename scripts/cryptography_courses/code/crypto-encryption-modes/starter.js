// Open (decrypt and verify) an AES-GCM message with Web Crypto. sealedHex = ciphertext || 16-byte tag.
function hexToBytes(hex) {
  if (typeof hex !== 'string' || !/^([0-9a-fA-F]{2})*$/.test(hex)) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return bytes
}

function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function openGcm(keyHex, ivHex, sealedHex, aadHex) {
  const key = hexToBytes(keyHex), iv = hexToBytes(ivHex), sealed = hexToBytes(sealedHex), aad = hexToBytes(aadHex)
  if (!key || !iv || !sealed || !aad) return null
  // TODO: return null unless the key has 16, 24 or 32 bytes, the IV has 12 bytes and sealed has at least 16 bytes.

  // TODO: import the raw key for AES-GCM decryption with crypto.subtle.importKey.
  // TODO: decrypt with { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 } and return bytesToHex(plaintext).
  // TODO: crypto.subtle.decrypt throws when the tag does not verify: catch the error and return null.
  return null
}

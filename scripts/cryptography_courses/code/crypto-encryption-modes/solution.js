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
  if (![16, 24, 32].includes(key.length) || iv.length !== 12 || sealed.length < 16) return null
  try {
    const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'AES-GCM' }, false, ['decrypt'])
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, cryptoKey, sealed)
    return bytesToHex(plaintext)
  } catch {
    return null // the tag did not verify: release nothing
  }
}

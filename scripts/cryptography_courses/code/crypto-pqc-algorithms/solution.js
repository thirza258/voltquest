// Reference solution: combine a classical and a post-quantum shared secret into one 32-byte key.
// IKM = pq ‖ classical (ML-KEM first, as in X25519MLKEM768), salt = empty,
// info = UTF-8 "hybrid-demo-v1" ‖ transcript, HKDF-SHA-256 with Web Crypto.
function parseHex(hex) {
  if (typeof hex !== 'string' || !/^(?:[0-9a-fA-F]{2})*$/.test(hex)) return null
  return Uint8Array.from(hex.match(/../g) ?? [], pair => parseInt(pair, 16))
}

async function hybridSecret(classicalHex, pqHex, transcriptHex) {
  const classical = parseHex(classicalHex)
  const pq = parseHex(pqHex)
  const transcript = parseHex(transcriptHex)
  if (!classical || !pq || !transcript || classical.length !== 32 || pq.length !== 32) return null
  const ikm = new Uint8Array([...pq, ...classical])
  const info = new Uint8Array([...new TextEncoder().encode('hybrid-demo-v1'), ...transcript])
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, 256)
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('')
}

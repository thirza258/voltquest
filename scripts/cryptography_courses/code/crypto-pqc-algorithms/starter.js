// Guided mode: combine an X25519 and an ML-KEM shared secret into one key with HKDF-SHA-256.
function parseHex(hex) {
  // TODO 1: return null unless hex is a string of hex digit pairs (upper or lower case).
  return Uint8Array.from(String(hex).match(/../g) ?? [], pair => parseInt(pair, 16))
}

async function hybridSecret(classicalHex, pqHex, transcriptHex) {
  const classical = parseHex(classicalHex)
  const pq = parseHex(pqHex)
  const transcript = parseHex(transcriptHex)
  // TODO 2: return null if a value is invalid or a secret is not exactly 32 bytes long.
  // TODO 3: the ML-KEM secret must come first (pq ‖ classical), as in X25519MLKEM768.
  const ikm = new Uint8Array([...classical, ...pq])
  const info = new Uint8Array([...new TextEncoder().encode('hybrid-demo-v1'), ...transcript])
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, 256)
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('')
}

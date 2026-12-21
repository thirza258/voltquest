// Guided mode: the receiver of the toolkit lab. Verify the keyless SHA-256 tag, then decrypt Vigenère.
// This design is a toy on purpose: the tests show what it catches and what it cannot stop.
async function openPacket(packet, key) {
  if (!packet || typeof packet.ciphertext !== 'string' || typeof packet.tag !== 'string' || typeof key !== 'string') return null
  // Key letters as shifts 0–25 (case-insensitive, non-letters ignored)
  const shifts = [...key.toUpperCase()].filter(ch => ch >= 'A' && ch <= 'Z').map(ch => ch.charCodeAt(0) - 65)
  if (!shifts.length) return null

  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(packet.ciphertext)))
  const digest = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  // TODO: return { ok: false, plaintext: null } when digest differs from packet.tag (compare in lowercase)

  let i = 0
  const plaintext = packet.ciphertext.replace(/[A-Za-z]/g, ch => {
    const base = ch <= 'Z' ? 65 : 97
    // TODO: shift ch back by the next key shift (advance i only on letters) and keep its case
    return ch
  })
  return { ok: true, plaintext }
}

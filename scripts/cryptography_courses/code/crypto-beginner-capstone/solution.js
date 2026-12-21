// Reference solution: check the keyless SHA-256 tag, then decrypt the Vigenère ciphertext.
// The design is deliberately weak (toy cipher, keyless tag): the tests show what it can and cannot stop.
async function openPacket(packet, key) {
  if (!packet || typeof packet.ciphertext !== 'string' || typeof packet.tag !== 'string' || typeof key !== 'string') return null
  const shifts = [...key.toUpperCase()].filter(ch => ch >= 'A' && ch <= 'Z').map(ch => ch.charCodeAt(0) - 65)
  if (!shifts.length) return null
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(packet.ciphertext)))
  const digest = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  if (digest !== packet.tag.toLowerCase()) return { ok: false, plaintext: null }
  let i = 0
  const plaintext = packet.ciphertext.replace(/[A-Za-z]/g, ch => {
    const base = ch <= 'Z' ? 65 : 97
    const shift = shifts[i++ % shifts.length]
    return String.fromCharCode(((ch.charCodeAt(0) - base - shift + 26) % 26) + base)
  })
  return { ok: true, plaintext }
}

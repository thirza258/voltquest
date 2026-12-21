// The IND-CPA game against two schemes, played with Web Crypto.
// "aes-cbc-fixed-iv": AES-CBC with an all-zero IV (deterministic, a misuse on purpose).
// "aes-gcm-random-nonce": AES-GCM with a fresh random 96-bit nonce per encryption.
async function cpaGame(scheme, m0, m1, bits) {
  const algorithms = { 'aes-cbc-fixed-iv': 'AES-CBC', 'aes-gcm-random-nonce': 'AES-GCM' }
  const name = algorithms[scheme]
  if (!name || typeof m0 !== 'string' || typeof m1 !== 'string') return null
  const messages = [new TextEncoder().encode(m0), new TextEncoder().encode(m1)]
  if (messages[0].length !== messages[1].length) return null          // the game demands |m0| = |m1|
  if (!Array.isArray(bits) || bits.length === 0 || bits.some(b => b !== 0 && b !== 1)) return null

  const toHex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('')

  // The encryption oracle Enc(k, m): the IV or nonce travels in front of the ciphertext.
  async function encrypt(key, message) {
    const iv = name === 'AES-CBC' ? new Uint8Array(16) : crypto.getRandomValues(new Uint8Array(12))
    const body = new Uint8Array(await crypto.subtle.encrypt({ name, iv }, key, message))
    return toHex(iv) + toHex(body)
  }

  const guesses = []
  let wins = 0
  for (const b of bits) {
    // One trial = one run of the game with a fresh, non-extractable key.
    const key = await crypto.subtle.generateKey({ name, length: 128 }, false, ['encrypt'])
    const reference = await encrypt(key, messages[0])      // adversary: oracle query on m0
    const challenge = await encrypt(key, messages[b])      // challenger: c* = Enc(k, m_b)
    const guess = challenge === reference ? 0 : 1          // adversary: b′
    guesses.push(guess)
    if (guess === b) wins += 1
  }
  const trials = bits.length
  const advantage = Math.round(2 * Math.abs(wins / trials - 0.5) * 1000) / 1000
  return { guesses, wins, trials, advantage }
}

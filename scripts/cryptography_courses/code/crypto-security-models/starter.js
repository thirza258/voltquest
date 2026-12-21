// The IND-CPA game against two schemes, played with Web Crypto.
// "aes-cbc-fixed-iv": AES-CBC with an all-zero IV (deterministic, a misuse on purpose).
// "aes-gcm-random-nonce": AES-GCM with a fresh random 96-bit nonce per encryption.
async function cpaGame(scheme, m0, m1, bits) {
  const algorithms = { 'aes-cbc-fixed-iv': 'AES-CBC', 'aes-gcm-random-nonce': 'AES-GCM' }
  const name = algorithms[scheme]
  if (!name) return null
  const messages = [new TextEncoder().encode(m0), new TextEncoder().encode(m1)]
  // TODO: return null when the two encodings differ in length (the game demands |m0| = |m1|).
  // TODO: return null when bits is empty or contains anything other than 0 or 1.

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
    // One trial = one run of the game with a fresh key.
    const key = await crypto.subtle.generateKey({ name, length: 128 }, false, ['encrypt'])
    // TODO: the adversary queries the oracle on m0, the challenger encrypts messages[b],
    // and the adversary guesses 0 if the two ciphertexts are equal, otherwise 1.
    const guess = 0
    guesses.push(guess)
    if (guess === b) wins += 1
  }
  const trials = bits.length
  // TODO: advantage = 2·|wins/trials − 1/2|, rounded to 3 decimal places.
  const advantage = 0
  return { guesses, wins, trials, advantage }
}

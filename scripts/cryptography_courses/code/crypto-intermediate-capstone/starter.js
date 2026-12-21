// Guided mode: seal a message with AES-256-GCM (Web Crypto) and prove three properties.
// Return { roundTrip, tamperDetected, aadBound, sealedBytes }, or null if message or aad is not a string.

// Complete helper: resolves to true when the promise rejects (for example, a failed decryption).
async function rejects(promise) {
  try {
    await promise
    return false
  } catch {
    return true
  }
}

async function sealOpen(message, aad) {
  if (typeof message !== 'string' || typeof aad !== 'string') return null
  const encoder = new TextEncoder()
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const additionalData = encoder.encode(aad)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, encoder.encode(message)))

  // TODO 1: decrypt `sealed` with the same iv and additionalData, decode it with TextDecoder,
  //         and set roundTrip to true when the text equals `message`.
  const roundTrip = false

  // TODO 2: copy `sealed`, flip one bit of the copy (copy[0] ^= 1) and check that decryption rejects it.
  const tamperDetected = false

  // TODO 3: check that decrypting the untouched `sealed` with different associated data (aad + '!') rejects.
  const aadBound = false

  return { roundTrip, tamperDetected, aadBound, sealedBytes: sealed.length }
}

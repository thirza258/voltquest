// Reference solution: an AES-256-GCM envelope with Web Crypto, checked for round trip, tamper detection
// and associated-data binding. The key is fresh and non-extractable, and the nonce comes from the CSPRNG.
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

  const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, sealed)
  const roundTrip = new TextDecoder().decode(opened) === message

  const tampered = sealed.slice()
  tampered[0] ^= 0x01
  const tamperDetected = await rejects(crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, tampered))

  const otherAad = encoder.encode(aad + '!')
  const aadBound = await rejects(crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: otherAad }, key, sealed))

  return { roundTrip, tamperDetected, aadBound, sealedBytes: sealed.length }
}

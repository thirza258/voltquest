// Guided mode: measure the avalanche effect of SHA-256 with Web Crypto.
async function avalanche(textA, textB) {
  if (typeof textA !== 'string' || typeof textB !== 'string') return null
  const encoder = new TextEncoder()
  const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

  // TODO: hash encoder.encode(textA) and encoder.encode(textB) with crypto.subtle.digest('SHA-256', …)
  //       (it returns a Promise of an ArrayBuffer) and wrap each result in a Uint8Array
  const a = new Uint8Array(32)
  const b = new Uint8Array(32)

  let differingBits = 0
  // TODO: XOR the two digests byte by byte and add up the 1 bits of each XOR result

  return { digestA: toHex(a), digestB: toHex(b), differingBits }
}

// Reference solution: SHA-256 with Web Crypto, then count the differing bits of the two digests.
async function avalanche(textA, textB) {
  if (typeof textA !== 'string' || typeof textB !== 'string') return null
  const encoder = new TextEncoder()
  const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  const [a, b] = await Promise.all([digest(textA), digest(textB)])
  let differingBits = 0
  for (let i = 0; i < a.length; i++) {
    let x = a[i] ^ b[i]
    while (x) {
      differingBits += x & 1
      x >>= 1
    }
  }
  return { digestA: toHex(a), digestB: toHex(b), differingBits }
}

// Guided mode: finite-field Diffie–Hellman with BigInt (teaching code, never real keys).
// The arguments are decimal strings and may be far above 2^53, so every number is a BigInt (1n, 2n, ...).

function modPow(base, exponent, modulus) {
  let result = 1n
  base %= modulus
  while (exponent > 0n) {
    // TODO 1: when the lowest bit of exponent is 1 (exponent & 1n), set result = result * base % modulus.
    // TODO 2: square the base: base = base * base % modulus.
    exponent >>= 1n // move to the next bit (keep this line)
  }
  return result
}

function dhShared(p, g, a, b) {
  const inputs = [p, g, a, b]
  if (!inputs.every(value => typeof value === 'string' && /^[0-9]+$/.test(value))) return null
  const [P, G, secretA, secretB] = inputs.map(BigInt)
  // TODO 3: return null unless 2n <= G <= P - 2n and both secrets are between 1n and P - 2n.

  const A = modPow(G, secretA, P)
  const B = modPow(G, secretB, P)
  // TODO 4: Alice computes B^a mod p, Bob computes A^b mod p.
  const aliceKey = 0n
  const bobKey = 0n
  return { A: A.toString(), B: B.toString(), aliceKey: aliceKey.toString(), bobKey: bobKey.toString() }
}

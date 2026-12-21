// Reference solution: finite-field Diffie–Hellman with BigInt and square-and-multiply.
// Teaching code: real systems use X25519 or vetted groups (RFC 7919) from a vetted library.
const DECIMAL = /^[0-9]+$/

function modPow(base, exponent, modulus) {
  let result = 1n
  base %= modulus
  while (exponent > 0n) {
    if (exponent & 1n) result = result * base % modulus
    base = base * base % modulus
    exponent >>= 1n
  }
  return result
}

function dhShared(p, g, a, b) {
  const inputs = [p, g, a, b]
  if (!inputs.every(value => typeof value === 'string' && DECIMAL.test(value))) return null
  const [P, G, secretA, secretB] = inputs.map(BigInt)
  if (G < 2n || G > P - 2n) return null
  if (secretA < 1n || secretA > P - 2n || secretB < 1n || secretB > P - 2n) return null
  const A = modPow(G, secretA, P)
  const B = modPow(G, secretB, P)
  return {
    A: A.toString(),
    B: B.toString(),
    aliceKey: modPow(B, secretA, P).toString(),
    bobKey: modPow(A, secretB, P).toString(),
  }
}

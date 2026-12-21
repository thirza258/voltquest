// Reference solution: toy Paillier with g = n + 1. Teaching parameters only; this code is not
// constant-time and must never protect real data.
function paillierAdd(p, q, m1, r1, m2, r2) {
  let values
  try {
    values = [p, q, m1, r1, m2, r2].map(value => BigInt(value))
  } catch {
    return null
  }
  const [P, Q, M1, R1, M2, R2] = values
  const gcd = (a, b) => {
    while (b !== 0n) [a, b] = [b, a % b]
    return a < 0n ? -a : a
  }
  const modPow = (base, exponent, modulus) => {
    let result = 1n
    base %= modulus
    while (exponent > 0n) {
      if (exponent & 1n) result = result * base % modulus
      base = base * base % modulus
      exponent >>= 1n
    }
    return result
  }
  const modInverse = (a, m) => {
    let [oldR, r] = [a % m, m]
    let [oldS, s] = [1n, 0n]
    while (r !== 0n) {
      const quotient = oldR / r
      ;[oldR, r] = [r, oldR - quotient * r]
      ;[oldS, s] = [s, oldS - quotient * s]
    }
    return oldR === 1n ? ((oldS % m) + m) % m : null
  }

  if (P < 2n || Q < 2n || P === Q) return null
  const n = P * Q
  const n2 = n * n
  const phi = (P - 1n) * (Q - 1n)
  if (gcd(n, phi) !== 1n) return null
  const valid = (m, r) => m >= 0n && m < n && r >= 1n && r < n && gcd(r, n) === 1n
  if (!valid(M1, R1) || !valid(M2, R2)) return null

  const lambda = phi / gcd(P - 1n, Q - 1n)       // lcm(p - 1, q - 1)
  const mu = modInverse(lambda, n)                // valid because g = n + 1
  if (mu === null) return null
  const encrypt = (m, r) => (1n + m * n) % n2 * modPow(r, n, n2) % n2
  const decrypt = c => (modPow(c, lambda, n2) - 1n) / n * mu % n

  const c1 = encrypt(M1, R1)
  const c2 = encrypt(M2, R2)
  const cSum = c1 * c2 % n2                       // E(m1) · E(m2) = E(m1 + m2 mod n)
  return { c1: c1.toString(), c2: c2.toString(), cSum: cSum.toString(), decrypted: decrypt(cSum).toString() }
}

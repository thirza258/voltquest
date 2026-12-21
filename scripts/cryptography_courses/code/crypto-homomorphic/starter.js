// Guided mode: toy Paillier with g = n + 1. Encrypt two messages with the given r values, add them
// under encryption and decrypt the sum. The helpers and input checks are done; fill in the TODOs.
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
  const mu = modInverse(lambda, n)
  if (mu === null) return null

  // TODO 1: encryption with g = n + 1 is c = (1 + m·n) · rⁿ mod n²
  const encrypt = (m, r) => 0n
  // TODO 2: decryption is m = L(c^λ mod n²) · μ mod n, where L(x) = (x − 1) / n
  const decrypt = c => 0n

  const c1 = encrypt(M1, R1)
  const c2 = encrypt(M2, R2)
  // TODO 3: the encryption of m1 + m2 is the product of the two ciphertexts modulo n²
  const cSum = 0n
  return { c1: c1.toString(), c2: c2.toString(), cSum: cSum.toString(), decrypted: decrypt(cSum).toString() }
}

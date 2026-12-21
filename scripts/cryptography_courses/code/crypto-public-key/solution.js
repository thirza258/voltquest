// Toy RSA with BigInt. Teaching sizes only: real RSA uses 2048-bit or larger moduli, OAEP padding and a library.
function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

function modInverse(a, m) {
  let [oldR, r] = [a, m]
  let [oldS, s] = [1n, 0n]
  while (r !== 0n) {
    const quotient = oldR / r
    ;[oldR, r] = [r, oldR - quotient * r]
    ;[oldS, s] = [s, oldS - quotient * s]
  }
  return ((oldS % m) + m) % m // oldR is gcd(a, m) = 1 here
}

function modPow(base, exponent, modulus) {
  let result = 1n % modulus
  base %= modulus
  while (exponent > 0n) {
    if (exponent & 1n) result = (result * base) % modulus
    base = (base * base) % modulus
    exponent >>= 1n
  }
  return result
}

function rsaToy(p, q, e, m) {
  let values
  try {
    values = [p, q, e, m].map(value => BigInt(String(value)))
  } catch {
    return null // not an integer
  }
  ;[p, q, e, m] = values
  if (p < 2n || q < 2n || e < 2n) return null
  const n = p * q
  const phi = (p - 1n) * (q - 1n)
  if (gcd(e, phi) !== 1n || m < 0n || m >= n) return null
  const d = modInverse(e, phi)
  const c = modPow(m, e, n)
  return { n: String(n), phi: String(phi), d: String(d), c: String(c), decrypted: String(modPow(c, d, n)) }
}

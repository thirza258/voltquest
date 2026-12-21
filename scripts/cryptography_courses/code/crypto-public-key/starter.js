// Toy RSA with BigInt. Teaching sizes only: real RSA uses 2048-bit or larger moduli, OAEP padding and a library.
function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

function modInverse(a, m) {
  // TODO: extended Euclidean algorithm. Start with (oldR, r) = (a, m) and (oldS, s) = (1n, 0n).
  // Repeat while r !== 0n: quotient = oldR / r, then (oldR, r) = (r, oldR - quotient * r)
  // and (oldS, s) = (s, oldS - quotient * s). Return oldS reduced into 0 … m - 1.
  return 0n
}

function modPow(base, exponent, modulus) {
  // TODO: square-and-multiply. result = 1n; base = base % modulus;
  // while exponent > 0n: if (exponent & 1n) multiply result by base; square base; exponent >>= 1n.
  return 0n
}

function rsaToy(p, q, e, m) {
  ;[p, q, e, m] = [p, q, e, m].map(value => BigInt(value))
  const n = p * q
  const phi = (p - 1n) * (q - 1n)
  // TODO: return null when gcd(e, phi) is not 1n, or when m is not in 0 <= m < n.
  const d = modInverse(e, phi)
  const c = modPow(m, e, n)
  const decrypted = modPow(c, d, n)
  return { n: String(n), phi: String(phi), d: String(d), c: String(c), decrypted: String(decrypted) }
}

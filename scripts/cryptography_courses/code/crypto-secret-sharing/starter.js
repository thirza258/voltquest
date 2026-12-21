// Shamir reconstruction: Lagrange interpolation at x = 0 over F_p, with BigInt.
// Teaching code: production systems should use a reviewed secret-sharing library.
function shamirCombine(prime, shares) {
  const p = BigInt(String(prime))
  const mod = a => ((a % p) + p) % p

  function modPow(base, exp) {
    let result = 1n
    base = mod(base)
    while (exp > 0n) {
      if (exp & 1n) result = (result * base) % p
      base = (base * base) % p
      exp >>= 1n
    }
    return result
  }
  const inverse = d => modPow(d, p - 2n)   // Fermat: p is prime and d ≢ 0

  if (!Array.isArray(shares) || shares.length === 0) return null
  const points = shares.map(([x, y]) => [BigInt(String(x)), BigInt(String(y))])
  // TODO: return null if any x or y is outside 0 … p − 1, if an x is 0, or if two x-values repeat.

  let secret = 0n
  for (let j = 0; j < points.length; j++) {
    const [xj, yj] = points[j]
    let weight = 1n
    for (let m = 0; m < points.length; m++) {
      if (m === j) continue
      const xm = points[m][0]
      // TODO: multiply weight by x_m · (x_m − x_j)⁻¹ mod p.
    }
    secret = mod(secret + yj * weight)
  }
  return secret
}

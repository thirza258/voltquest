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
  const points = []
  const seen = new Set()
  for (const share of shares) {
    if (!Array.isArray(share) || share.length !== 2) return null
    let x, y
    try {
      x = BigInt(String(share[0]))
      y = BigInt(String(share[1]))
    } catch {
      return null                                     // not an integer
    }
    if (x <= 0n || x >= p || y < 0n || y >= p) return null   // x = 0 would be the secret itself
    if (seen.has(x.toString())) return null          // a repeated x makes the weights divide by zero
    seen.add(x.toString())
    points.push([x, y])
  }

  let secret = 0n
  for (let j = 0; j < points.length; j++) {
    const [xj, yj] = points[j]
    let weight = 1n                                   // ℓ_j(0) = Π x_m · (x_m − x_j)⁻¹
    for (let m = 0; m < points.length; m++) {
      if (m === j) continue
      const xm = points[m][0]
      weight = mod(weight * xm * inverse(mod(xm - xj)))
    }
    secret = mod(secret + yj * weight)
  }
  return secret
}

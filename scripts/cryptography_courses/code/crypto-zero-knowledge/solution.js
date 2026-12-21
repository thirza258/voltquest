// Schnorr's protocol in the subgroup of prime order q of Z_p* (teaching sizes only).
// verify:  accept (t, c, s) when g^s ≡ t·y^c (mod p) and every value is in range.
// extract: two transcripts with the same commitment t reveal x = (s1 − s2)·(c1 − c2)⁻¹ mod q.
function schnorr(action, params) {
  const mod = (a, m) => ((a % m) + m) % m

  function modPow(base, exp, m) {
    let result = 1n
    base = mod(base, m)
    while (exp > 0n) {
      if (exp & 1n) result = (result * base) % m
      base = (base * base) % m
      exp >>= 1n
    }
    return result
  }

  if (action === 'verify') {
    const p = BigInt(params.p), q = BigInt(params.q), g = BigInt(params.g)
    const y = BigInt(params.y), t = BigInt(params.t), c = BigInt(params.c), s = BigInt(params.s)
    // Membership: without it, p − y (order 2q) passes whenever c is even.
    const inSubgroup = v => v > 0n && v < p && modPow(v, q, p) === 1n
    if (!inSubgroup(y) || !inSubgroup(t)) return false
    // Canonical ranges: s + q would also satisfy the equation.
    if (c < 0n || c >= q || s < 0n || s >= q) return false
    return modPow(g, s, p) === (t * modPow(y, c, p)) % p
  }

  if (action === 'extract') {
    const q = BigInt(params.q)
    const c1 = BigInt(params.c1), s1 = BigInt(params.s1), c2 = BigInt(params.c2), s2 = BigInt(params.s2)
    const dc = mod(c1 - c2, q)
    if (dc === 0n) return null                      // equal challenges: one equation, two unknowns
    return mod(mod(s1 - s2, q) * modPow(dc, q - 2n, q), q)
  }

  return null
}

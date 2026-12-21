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
    // TODO: return false unless y and t are in the subgroup: 0 < v < p and v^q ≡ 1 (mod p).
    // TODO: return false unless 0 ≤ c < q and 0 ≤ s < q.
    // TODO: return whether g^s ≡ t·y^c (mod p).
    return false
  }

  if (action === 'extract') {
    const q = BigInt(params.q)
    const c1 = BigInt(params.c1), s1 = BigInt(params.s1), c2 = BigInt(params.c2), s2 = BigInt(params.s2)
    const dc = mod(c1 - c2, q)
    // TODO: return null when dc is 0 (equal challenges give two copies of one equation).
    // TODO: return (s1 − s2)·dc⁻¹ mod q, with dc⁻¹ = dc^(q − 2) mod q because q is prime.
    return null
  }

  return null
}

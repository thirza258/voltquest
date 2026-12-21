// Guided mode: crack a linear congruential generator X(n+1) = (a·X(n) + c) mod m.
// You know the prime modulus m and three or more consecutive outputs; a and c are unknown.
function crackLcg(modulus, outputs, count) {
  const m = BigInt(modulus)
  if (m < 2n || !Array.isArray(outputs) || outputs.length < 3) return null
  const xs = outputs.map(value => BigInt(value))
  if (xs.some(x => x < 0n || x >= m)) return null
  const mod = value => ((value % m) + m) % m

  // Multiplicative inverse modulo m by the extended Euclidean algorithm (null when none exists).
  function inverse(value) {
    let r0 = mod(value), r1 = m, s0 = 1n, s1 = 0n
    while (r1 !== 0n) {
      const q = r0 / r1
      let t = r0 - q * r1
      r0 = r1
      r1 = t
      t = s0 - q * s1
      s0 = s1
      s1 = t
    }
    return r0 === 1n ? mod(s0) : null
  }

  // TODO: X2 − X1 ≡ a·(X1 − X0) (mod m), so a = (X2 − X1)·(X1 − X0)⁻¹ mod m.
  //       Return null when X1 − X0 has no inverse.
  const a = 0n
  // TODO: c = X1 − a·X0 (mod m)
  const c = 0n
  // TODO: return null unless (a·X(i−1) + c) mod m equals X(i) for every given output
  const next = []
  // TODO: starting from the last output, append `count` more outputs as decimal strings
  return { a: a.toString(), c: c.toString(), next }
}

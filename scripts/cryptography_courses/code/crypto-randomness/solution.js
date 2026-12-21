// Reference solution: recover an LCG's constants from consecutive outputs, then run it forward.
function crackLcg(modulus, outputs, count) {
  let m, xs
  try {
    m = BigInt(modulus)
    xs = Array.isArray(outputs) ? outputs.map(value => BigInt(value)) : []
  } catch {
    return null
  }
  if (m < 2n || xs.length < 3 || !Number.isInteger(count) || count < 0) return null
  if (xs.some(x => x < 0n || x >= m)) return null
  const mod = value => ((value % m) + m) % m

  // Extended Euclid: value⁻¹ mod m, or null when gcd(value, m) ≠ 1.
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

  // X2 − X1 ≡ a·(X1 − X0) (mod m): c cancels out.
  const d = inverse(xs[1] - xs[0])
  if (d === null) return null
  const a = mod((xs[2] - xs[1]) * d)
  const c = mod(xs[1] - a * xs[0])
  for (let i = 1; i < xs.length; i++) {
    if (mod(a * xs[i - 1] + c) !== xs[i]) return null
  }
  const next = []
  let x = xs[xs.length - 1]
  for (let i = 0; i < count; i++) {
    x = mod(a * x + c)
    next.push(x.toString())
  }
  return { a: a.toString(), c: c.toString(), next }
}

// Point addition on y² = x³ + ax + b over F_p (toy sizes: p < 2^24).
// Points are [x, y] arrays; null is the point at infinity O.
// Teaching code: affine formulas, not constant time. Never use it for real keys.
function ecAdd(p, a, b, P, Q) {
  const mod = n => ((n % p) + p) % p

  // Modular inverse by Fermat's little theorem: d^(p − 2) mod p for prime p and d ≢ 0.
  function inv(d) {
    let result = 1
    let base = mod(d)
    let e = p - 2
    while (e > 0) {
      if (e % 2 === 1) result = (result * base) % p
      base = (base * base) % p
      e = Math.floor(e / 2)
    }
    return result
  }

  function onCurve(point) {
    if (point === null) return true
    // TODO: return false unless point is [x, y] with integers 0 ≤ x, y < p,
    // then compare y² with x³ + ax + b (mod p). Reduce after every product.
    return true
  }

  if (!onCurve(P) || !onCurve(Q)) return 'invalid point'
  if (P === null) return Q
  if (Q === null) return P

  const [x1, y1] = P
  const [x2, y2] = Q

  // TODO: when x1 === x2 and y1 + y2 ≡ 0 (mod p), the sum is the point at infinity: return null.

  let lambda
  if (x1 === x2) {
    // TODO: tangent slope λ = (3x₁² + a) · (2y₁)⁻¹ mod p
    lambda = 0
  } else {
    // TODO: chord slope λ = (y₂ − y₁) · (x₂ − x₁)⁻¹ mod p
    lambda = 0
  }

  const x3 = mod(lambda * lambda - x1 - x2)
  const y3 = mod(lambda * (x1 - x3) - y1)
  return [x3, y3]
}

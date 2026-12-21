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

  // Validate before any arithmetic: the formulas below never use b, so an unchecked point from
  // another curve (an invalid-curve attack) would be processed silently.
  function onCurve(point) {
    if (point === null) return true
    if (!Array.isArray(point) || point.length !== 2) return false
    const [x, y] = point
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= p || y >= p) return false
    const right = mod(mod(mod(x * x) * x) + mod(a * x) + b)
    return mod(y * y) === right
  }

  if (!onCurve(P) || !onCurve(Q)) return 'invalid point'
  if (P === null) return Q
  if (Q === null) return P

  const [x1, y1] = P
  const [x2, y2] = Q

  // Q = −P (this includes doubling a point with y = 0): a vertical line, so the sum is O.
  if (x1 === x2 && mod(y1 + y2) === 0) return null

  const lambda = x1 === x2
    ? mod(mod(3 * mod(x1 * x1) + a) * inv(2 * y1))   // tangent: P = Q
    : mod(mod(y2 - y1) * inv(x2 - x1))               // chord: P ≠ ±Q

  const x3 = mod(lambda * lambda - x1 - x2)
  const y3 = mod(lambda * (x1 - x3) - y1)
  return [x3, y3]
}

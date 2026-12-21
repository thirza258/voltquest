// schnorr(action, params): Schnorr's protocol with decimal-string inputs (use BigInt).
// "verify"  { p, q, g, y, t, c, s }   → true when y, t are in the order-q subgroup, c, s < q and g^s ≡ t·y^c (mod p)
// "extract" { q, c1, s1, c2, s2 }     → x = (s1 − s2)·(c1 − c2)⁻¹ mod q, or null when c1 ≡ c2 (mod q)
// Any other action → null.
function schnorr(action, params) {
  // Your code here.
}

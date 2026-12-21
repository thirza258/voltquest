// Modular inverse with the extended Euclidean algorithm. BigInt keeps numbers above 2^53 exact.
function modInverse(a, m) {
  const M = BigInt(m)
  if (M < 2n) return null
  const A = ((BigInt(a) % M) + M) % M   // % keeps the sign of its left operand, so add M first

  let oldR = A, r = M     // remainders
  let oldS = 1n, s = 0n   // coefficients: every remainder is congruent to A times its coefficient mod M
  while (r !== 0n) {
    const q = oldR / r    // BigInt division rounds toward zero
    const nextR = oldR - q * r
    oldR = r
    r = nextR
    // TODO 1: update the coefficients in the same way (nextS = oldS - q * s, then shift them).
  }
  // TODO 2: oldR is now gcd(A, M). Return null unless it is 1n.
  // TODO 3: oldS may be negative. Bring it into the range 0 … M − 1 before returning it.
  return oldS.toString()
}

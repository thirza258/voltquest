// Guided mode: modular exponentiation by square-and-multiply, with BigInt.
// The arguments are decimal strings; return the result as a decimal string, or null for invalid input.
function modPow(base, exponent, modulus) {
  const m = BigInt(modulus)
  let e = BigInt(exponent)
  // TODO: return null when the modulus is not positive or the exponent is negative

  if (m === 1n) return '0'
  // Reduce the base into 0 … m − 1 first (JavaScript's % keeps the sign of a negative base)
  let b = ((BigInt(base) % m) + m) % m
  let result = 1n
  while (e > 0n) {
    // TODO: if the lowest bit of e is 1, multiply result by b and reduce modulo m
    // TODO: square b and reduce modulo m
    e >>= 1n
  }
  return result.toString()
}

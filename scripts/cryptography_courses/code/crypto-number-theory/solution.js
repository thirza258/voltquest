// Reference solution: right-to-left square-and-multiply on BigInt values.
// (The lesson's table reads the exponent from the left; both orders give the same result.)
function modPow(base, exponent, modulus) {
  const m = BigInt(modulus)
  let e = BigInt(exponent)
  if (m <= 0n || e < 0n) return null
  if (m === 1n) return '0'
  let b = ((BigInt(base) % m) + m) % m
  let result = 1n
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m
    b = (b * b) % m
    e >>= 1n
  }
  return result.toString()
}

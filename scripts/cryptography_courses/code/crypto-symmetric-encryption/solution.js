// Multiplication in GF(2^8) as AES uses it (FIPS 197): bytes are polynomials over GF(2), and products
// are reduced modulo m(x) = x^8 + x^4 + x^3 + x + 1, written 0x11b.
function gfMul(a, b) {
  const isByte = value => Number.isInteger(value) && value >= 0 && value <= 255
  if (!isByte(a) || !isByte(b)) return null

  let result = 0
  while (b > 0) {
    if (b & 1) result ^= a // add a * x^i for every set bit i of b
    a <<= 1 // multiply a by x
    if (a & 0x100) a ^= 0x11b // reduce: x^8 = x^4 + x^3 + x + 1
    b >>= 1
  }
  return result
}

// Multiplication in GF(2^8) as AES uses it (FIPS 197): bytes are polynomials over GF(2), and products
// are reduced modulo m(x) = x^8 + x^4 + x^3 + x + 1, written 0x11b.
function gfMul(a, b) {
  // TODO: return null unless a and b are both integers from 0 to 255.

  let result = 0
  while (b > 0) {
    if (b & 1) {
      // TODO: add the current a to the result (addition in GF(2^8) is XOR).
    }
    a = a << 1 // multiply a by x
    // TODO: if a now has bit 8 set (a & 0x100), reduce it by XORing with 0x11b.
    b = b >> 1
  }
  return result
}

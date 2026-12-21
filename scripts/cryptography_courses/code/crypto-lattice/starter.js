// Guided mode: decrypt one bit of a toy Regev LWE ciphertext (u, v) with the secret s.
// d = v - <u, s> (mod q) equals the summed error plus bit * floor(q/2).
function lweDecryptBit(q, s, u, v) {
  if (!Number.isInteger(q) || q < 4 || q > 65536) return -1
  // TODO 1: return -1 when s or u is not an array, is empty, or the lengths differ.
  const reduce = x => x % q                        // TODO 2: JavaScript's % can return a negative number; fold it into 0..q-1
  let inner = 0
  for (let i = 0; i < s.length; i += 1) inner = (inner + reduce(u[i]) * reduce(s[i])) % q
  const d = reduce(v - inner)
  const half = Math.floor(q / 2)
  // TODO 3: compare the distance from d to half with the distance from d to 0 measured modulo q
  // (that is, min(d, q - d)). Return 1 only when d is strictly closer to half.
  return d > half ? 1 : 0
}

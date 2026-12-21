// Reference solution: decrypt one bit of a toy Regev LWE ciphertext (u, v) with the secret s.
function lweDecryptBit(q, s, u, v) {
  if (!Number.isInteger(q) || q < 4 || q > 65536) return -1
  if (!Array.isArray(s) || !Array.isArray(u) || s.length === 0 || s.length !== u.length) return -1
  if (![...s, ...u, v].every(Number.isInteger)) return -1
  const reduce = x => ((x % q) + q) % q          // JavaScript's % keeps the sign, so fold into 0..q-1
  let inner = 0
  for (let i = 0; i < s.length; i += 1) inner = (inner + reduce(u[i]) * reduce(s[i])) % q
  const d = reduce(v - inner)                     // = sum of errors + bit * floor(q/2)  (mod q)
  const half = Math.floor(q / 2)
  const toZero = Math.min(d, q - d)               // distance to 0, measured around the circle
  const toHalf = Math.abs(d - half)
  return toHalf < toZero ? 1 : 0
}

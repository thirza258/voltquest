// Modular inverse by the extended Euclidean algorithm on BigInt values.
function modInverse(a, m) {
  const M = BigInt(m)
  if (M < 2n) return null
  const A = ((BigInt(a) % M) + M) % M
  let oldR = A, r = M
  let oldS = 1n, s = 0n
  while (r !== 0n) {
    const q = oldR / r
    ;[oldR, r] = [r, oldR - q * r]
    ;[oldS, s] = [s, oldS - q * s]
  }
  if (oldR !== 1n) return null
  return (((oldS % M) + M) % M).toString()
}

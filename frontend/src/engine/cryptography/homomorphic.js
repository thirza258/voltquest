/**
 * Homomorphic encryption for the lab (tool `homomorphic`):
 * - Paillier (1999) with g = n + 1: keys from p and q, encryption c = g^m · r^n mod n², decryption
 *   m = L(c^λ mod n²)·μ mod n with L(u) = (u − 1)/n, addition c₁·c₂ and scalar multiplication c^k;
 * - an integer bit scheme in the style of DGHV (2010): c = m + 2r + p·q′ reduced modulo the public
 *   x₀ = p·q₀, decryption (c mod p, centred) mod 2. The noise e = 2r + m adds under addition and
 *   multiplies under multiplication; once |e| ≥ p/2 decryption fails. `refresh` decrypts and
 *   re-encrypts with the secret key: a simulation of what bootstrapping achieves, not bootstrapping.
 * Teaching code with teaching sizes; nothing here is secure.
 */
import { bitLength, gcd, isProbablePrime, lcm, mod, modInverse, modPow, modPowSteps } from './math.js'

export const MAX_PAILLIER_PRIME_BITS = 64
export const MIN_SECRET_BITS = 16
export const MAX_SECRET_BITS = 64
export const MIN_NOISE_BITS = 1
export const MAX_NOISE_BITS = 16
export const MAX_OPS = 20

/** Checks Paillier primes; returns an error string or null. */
export function checkPaillierPrimes(p, q) {
  for (const [name, value] of [['p', p], ['q', q]]) {
    if (value < 3n || !isProbablePrime(value)) return `${name} = ${value} is not an odd prime.`
    if (bitLength(value) > MAX_PAILLIER_PRIME_BITS) return `${name} has ${bitLength(value)} bits; this lab allows at most ${MAX_PAILLIER_PRIME_BITS}.`
  }
  if (p === q) return 'p and q must be different primes.'
  const n = p * q
  if (gcd(n, (p - 1n) * (q - 1n)) !== 1n) return `gcd(n, (p − 1)(q − 1)) = ${gcd(n, (p - 1n) * (q - 1n))}, not 1: one prime divides the other minus one. Choose primes of the same size.`
  return null
}

/** Keys with g = n + 1: λ = lcm(p − 1, q − 1), μ = (L(g^λ mod n²))⁻¹ mod n. */
export function paillierKeys(p, q) {
  const error = checkPaillierPrimes(p, q)
  if (error) throw new Error(error)
  const n = p * q
  const n2 = n * n
  const g = n + 1n
  const lambda = lcm(p - 1n, q - 1n)
  const u = modPow(g, lambda, n2)
  const L = (u - 1n) / n
  const mu = modInverse(mod(L, n), n)
  return { p, q, n, n2, g, lambda, u, L, mu }
}

/** A random r in [1, n) with gcd(r, n) = 1 from a seeded generator (bounded attempts). */
export function randomUnit(n, rng) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const r = rng.bigBelow(n)
    if (r > 0n && gcd(r, n) === 1n) return r
  }
  throw new Error('No r coprime to n was found.')
}

/** c = g^m · r^n mod n². With g = n + 1, g^m mod n² = 1 + m·n. */
export function paillierEncrypt({ n, n2, g }, m, r) {
  if (m < 0n || m >= n) throw new Error(`The message must satisfy 0 ≤ m < n = ${n}.`)
  if (r <= 0n || r >= n || gcd(r, n) !== 1n) throw new Error('r must be in 1…n − 1 and coprime to n.')
  const gm = modPow(g, m, n2)
  const rn = modPow(r, n, n2)
  return { c: mod(gm * rn, n2), gm, rn }
}

/** m = L(c^λ mod n²)·μ mod n, L(u) = (u − 1)/n. */
export function paillierDecrypt({ n, n2, lambda, mu }, c) {
  const u = modPow(c, lambda, n2)
  const L = (u - 1n) / n
  return { m: mod(L * mu, n), u, L }
}

/** Enc(m₁)·Enc(m₂) mod n² decrypts to m₁ + m₂ mod n. */
export const paillierAdd = ({ n2 }, c1, c2) => mod(c1 * c2, n2)

/** Enc(m)^k mod n² decrypts to k·m mod n. */
export const paillierScalar = ({ n2 }, c, k) => modPow(c, k, n2)

/** Multiplications mod n² that square-and-multiply needs for base^exponent (operation counts). */
export const powCost = (exponent, modulus) => (exponent > 0n ? modPowSteps(2n, exponent, modulus).multiplications : 0)

/** Centred remainder of value mod p in (−p/2, p/2] (p odd). */
export function centered(value, p) {
  const r = mod(value, p)
  return r > (p - 1n) / 2n ? r - p : r
}

/**
 * DGHV-style keys: a secret odd p of exactly `secretBits` bits and the public x₀ = p·q₀ with q₀ of
 * 2·secretBits bits (teaching sizes).
 */
export function dghvKeys({ secretBits, rng }) {
  if (!Number.isInteger(secretBits) || secretBits < MIN_SECRET_BITS || secretBits > MAX_SECRET_BITS) throw new Error(`The secret has ${MIN_SECRET_BITS}-${MAX_SECRET_BITS} bits.`)
  const top = 1n << BigInt(secretBits - 1)
  const p = top + 2n * rng.bigBelow(top / 2n) + 1n
  const qTop = 1n << BigInt(2 * secretBits - 1)
  const q0 = qTop + rng.bigBelow(qTop)
  return { p, q0, x0: p * q0 }
}

/** Encrypts bit m as c = m + 2r + p·multiplier mod x₀; the noise is e = 2r + m. */
export function dghvEncrypt({ p, x0 }, m, r, multiplier) {
  if (m !== 0 && m !== 1) throw new Error('This scheme encrypts single bits.')
  const noise = BigInt(m) + 2n * r
  return { c: mod(noise + p * multiplier, x0), noise }
}

/**
 * Fresh randomness: r with |r| of exactly ρ bits (2^(ρ−1) ≤ |r| < 2^ρ) and a random sign, so every fresh
 * noise e = 2r + m has about ρ + 1 bits (DGHV draws r from (−2^ρ, 2^ρ); a fixed size makes the growth
 * easy to read), and a multiplier q′ uniform in [0, q₀).
 */
export function freshRandomness({ q0 }, noiseBits, rng) {
  if (!Number.isInteger(noiseBits) || noiseBits < MIN_NOISE_BITS || noiseBits > MAX_NOISE_BITS) throw new Error(`Fresh noise has ${MIN_NOISE_BITS}-${MAX_NOISE_BITS} bits.`)
  const half = 1n << BigInt(noiseBits - 1)
  const magnitude = half + rng.bigBelow(half)
  return { r: rng.int(2) ? -magnitude : magnitude, multiplier: rng.bigBelow(q0) }
}

/** Decryption: the centred remainder of c mod p (equal to the noise while |noise| < p/2), then mod 2. */
export function dghvDecrypt({ p }, c) {
  const remainder = centered(c, p)
  return { bit: Number(mod(remainder, 2n)), remainder }
}

const abs = value => (value < 0n ? -value : value)

/** Parses "add,mul,…" into a list of operations (at most MAX_OPS). */
export function parseOps(text) {
  const ops = String(text ?? '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean)
  if (!ops.length) throw new Error('List at least one operation: add or mul.')
  if (ops.length > MAX_OPS) throw new Error(`Use at most ${MAX_OPS} operations.`)
  const bad = ops.find(op => op !== 'add' && op !== 'mul')
  if (bad) throw new Error(`"${bad}" is not an operation; use add or mul.`)
  return ops
}

/**
 * Runs a chain of operations: the result starts as a fresh encryption of a random bit; each operation
 * combines it with a fresh encryption of the next random bit (add = XOR, mul = AND), reduced mod x₀.
 * The exact noise is tracked in the clear next to the plaintext. With `refresh`, before an operation
 * whose result would reach |e| ≥ p/2 the running ciphertext is decrypted and re-encrypted with fresh
 * noise (`refreshRng`): a simulation of what bootstrapping achieves. When no operation needs it, the
 * final result is refreshed once instead. A ciphertext whose noise already reached p/2 is never
 * refreshed (it no longer decrypts to the right bit). Operands are drawn before the run, so runs with
 * and without refresh use the same inputs.
 */
export function runNoiseCircuit({ ops, secretBits, noiseBits, rng, refreshRng = null, refresh = false }) {
  const list = Array.isArray(ops) ? ops : parseOps(ops)
  if (list.length > MAX_OPS) throw new Error(`Use at most ${MAX_OPS} operations.`)
  const keys = dghvKeys({ secretBits, rng })
  const limit = (keys.p - 1n) / 2n
  const encryptFresh = (bit, source) => {
    const { r, multiplier } = freshRandomness(keys, noiseBits, source)
    return { bit, r, multiplier, ...dghvEncrypt(keys, bit, r, multiplier) }
  }
  const bits = Array.from({ length: list.length + 1 }, () => rng.int(2))
  const operands = bits.map(bit => encryptFresh(bit, rng))
  const describe = (index, op, current, plain, extra = {}) => {
    const decrypted = dghvDecrypt(keys, current.c)
    const within = abs(current.noise) <= limit
    const status = within ? 'ok' : decrypted.bit === plain ? 'lucky' : 'failed'
    return { index, op, c: current.c, noise: current.noise, noiseBits: bitLength(abs(current.noise)), plain, decrypted: decrypted.bit, remainder: decrypted.remainder, within, status, ...extra }
  }
  let current = { c: operands[0].c, noise: operands[0].noise }
  let plain = bits[0]
  const steps = [describe(0, 'encrypt', current, plain, { operandBit: bits[0], r: operands[0].r })]
  let refreshes = 0
  let firstFailure = null
  list.forEach((op, i) => {
    const operand = operands[i + 1]
    const predicted = op === 'add' ? current.noise + operand.noise : current.noise * operand.noise
    if (refresh && abs(predicted) > limit && abs(current.noise) <= limit) {
      if (!refreshRng) throw new Error('Refresh needs its own generator.')
      const bit = dghvDecrypt(keys, current.c).bit
      const renewed = encryptFresh(bit, refreshRng)
      current = { c: renewed.c, noise: renewed.noise }
      refreshes += 1
      steps.push(describe(steps.length, 'refresh', current, plain, { simulated: true }))
    }
    current = op === 'add'
      ? { c: mod(current.c + operand.c, keys.x0), noise: current.noise + operand.noise }
      : { c: mod(current.c * operand.c, keys.x0), noise: current.noise * operand.noise }
    plain = op === 'add' ? plain ^ operand.bit : plain & operand.bit
    const step = describe(steps.length, op, current, plain, { operandBit: operand.bit, operandNoise: operand.noise })
    if (step.status !== 'ok' && firstFailure === null) firstFailure = step.index
    steps.push(step)
  })
  // With refresh and nothing to rescue, refresh the result once so the reset of the noise is visible.
  if (refresh && refreshes === 0 && steps.at(-1).within) {
    if (!refreshRng) throw new Error('Refresh needs its own generator.')
    const renewed = encryptFresh(dghvDecrypt(keys, current.c).bit, refreshRng)
    current = { c: renewed.c, noise: renewed.noise }
    refreshes += 1
    steps.push(describe(steps.length, 'refresh', current, plain, { simulated: true, final: true }))
  }
  const final = steps.at(-1)
  return {
    keys,
    limit,
    limitBits: bitLength(limit),
    freshBound: 2n * ((1n << BigInt(noiseBits)) - 1n) + 1n,
    freshBits: noiseBits + 1,
    bits,
    operands,
    steps,
    refreshes,
    firstFailure,
    final,
    peakBits: Math.max(...steps.map(step => step.noiseBits)),
    counts: { add: list.filter(op => op === 'add').length, mul: list.filter(op => op === 'mul').length },
  }
}

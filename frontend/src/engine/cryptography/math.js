/**
 * Number theory on BigInt for the cryptography labs: modular arithmetic with step tables, the
 * (extended) Euclidean algorithm, square-and-multiply, Miller-Rabin, factorization, Euler's totient
 * and the Chinese remainder theorem. Teaching code: correct, bounded, and not constant-time.
 */

export const MAX_BITS = 4096

/** Parses a bigint, safe integer or integer string (decimal, or 0x / 0b prefixed). */
export function toBigInt(value, name = 'value') {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a whole number.`)
    return BigInt(value)
  }
  const text = String(value ?? '').trim().replace(/[_\s,]/g, '')
  if (!/^-?(?:\d+|0x[0-9a-f]+|0b[01]+)$/i.test(text)) throw new Error(`${name} must be a whole number.`)
  const negative = text.startsWith('-')
  const result = BigInt(negative ? text.slice(1) : text)
  if (bitLength(result) > MAX_BITS) throw new Error(`${name} is larger than ${MAX_BITS} bits.`)
  return negative ? -result : result
}

export const bitLength = n => (n === 0n ? 0 : (n < 0n ? -n : n).toString(2).length)

export function mod(a, m) {
  if (m <= 0n) throw new Error('The modulus must be positive.')
  const r = a % m
  return r < 0n ? r + m : r
}

export function gcd(a, b) {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b
  while (b) [a, b] = [b, a % b]
  return a
}

export const lcm = (a, b) => (a === 0n || b === 0n ? 0n : (a < 0n ? -a : a) / gcd(a, b) * (b < 0n ? -b : b))

/** Euclid's algorithm with its table: rows of { a, b, q, r } where a = q·b + r. */
export function euclidSteps(a, b) {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b
  const rows = []
  while (b) {
    const q = a / b, r = a % b
    rows.push({ a, b, q, r })
    ;[a, b] = [b, r]
  }
  return { gcd: a, rows }
}

/**
 * Extended Euclidean algorithm. Rows follow the textbook table r_i, s_i, t_i, q_i with
 * r_i = s_i·a + t_i·b; the last non-zero r is gcd(a, b) and its s, t are Bézout coefficients.
 */
export function egcd(a, b) {
  let [r0, r1, s0, s1, t0, t1] = [a, b, 1n, 0n, 0n, 1n]
  const rows = [{ r: r0, s: s0, t: t0, q: null }]
  while (r1 !== 0n) {
    const q = r0 / r1
    rows[rows.length - 1].q = q
    rows.push({ r: r1, s: s1, t: t1, q: null })
    ;[r0, r1] = [r1, r0 - q * r1]
    ;[s0, s1] = [s1, s0 - q * s1]
    ;[t0, t1] = [t1, t0 - q * t1]
  }
  rows.push({ r: 0n, s: s1, t: t1, q: null })
  if (r0 < 0n) [r0, s0, t0] = [-r0, -s0, -t0]
  return { gcd: r0, x: s0, y: t0, rows }
}

/** Inverse of a modulo m, or null when gcd(a, m) ≠ 1. */
export function modInverse(a, m) {
  if (m <= 0n) throw new Error('The modulus must be positive.')
  if (m === 1n) return 0n
  const { gcd: g, x } = egcd(mod(a, m), m)
  return g === 1n ? mod(x, m) : null
}

/**
 * base^exponent mod m by left-to-right square-and-multiply. `steps` lists, for each exponent bit from
 * the most significant, the value after squaring and after the optional multiply.
 */
export function modPowSteps(base, exponent, m) {
  if (m <= 0n) throw new Error('The modulus must be positive.')
  if (exponent < 0n) {
    const inverse = modInverse(base, m)
    if (inverse === null) throw new Error('A negative exponent needs an inverse, and this base has none.')
    return modPowSteps(inverse, -exponent, m)
  }
  const b = mod(base, m)
  let value = 1n % m
  const steps = []
  for (const bit of exponent.toString(2)) {
    if (exponent === 0n) break
    const squared = (value * value) % m
    value = bit === '1' ? (squared * b) % m : squared
    steps.push({ bit: Number(bit), squared, value })
  }
  return { value, steps, multiplications: steps.length + steps.filter(step => step.bit).length }
}

export function modPow(base, exponent, m) {
  if (m <= 0n) throw new Error('The modulus must be positive.')
  if (exponent < 0n) return modPowSteps(base, exponent, m).value
  let result = 1n % m, b = mod(base, m), e = exponent
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m
    b = (b * b) % m
    e >>= 1n
  }
  return result
}

const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n, 53n, 59n, 61n, 67n, 71n, 73n, 79n, 83n, 89n, 97n]

/**
 * Miller-Rabin with fixed bases (the first 25 primes). Deterministic for n < 3.3·10²⁴ and an error
 * probability below 4⁻²⁵ beyond. Returns the witness that proves a number composite.
 */
export function millerRabin(n) {
  if (n < 2n) return { prime: false, reason: 'Numbers below 2 are not prime.' }
  for (const p of SMALL_PRIMES) {
    if (n === p) return { prime: true, reason: `${n} is a small prime.` }
    if (n % p === 0n) return { prime: false, witness: p, reason: `${p} divides ${n}.` }
  }
  let d = n - 1n, s = 0
  while ((d & 1n) === 0n) { d >>= 1n; s += 1 }
  const rounds = []
  for (const a of SMALL_PRIMES) {
    let x = modPow(a, d, n)
    const sequence = [x]
    if (x === 1n || x === n - 1n) { rounds.push({ base: a, sequence, passed: true }); continue }
    let passed = false
    for (let i = 1; i < s; i++) {
      x = (x * x) % n
      sequence.push(x)
      if (x === n - 1n) { passed = true; break }
    }
    rounds.push({ base: a, sequence, passed })
    if (!passed) return { prime: false, witness: a, d, s, rounds, reason: `Base ${a} is a Miller-Rabin witness: ${n} is composite.` }
  }
  return { prime: true, d, s, rounds, reason: n < 3317044064679887385961981n ? 'Deterministic Miller-Rabin: prime.' : 'Probable prime (25 Miller-Rabin bases).' }
}

export const isProbablePrime = n => millerRabin(n).prime

/** Primes up to limit (≤ 1,000,000) by the sieve of Eratosthenes. */
export function sieve(limit) {
  if (!Number.isInteger(limit) || limit < 2) return []
  if (limit > 1_000_000) throw new Error('The sieve limit is at most 1,000,000.')
  const composite = new Uint8Array(limit + 1)
  const primes = []
  for (let i = 2; i <= limit; i++) {
    if (composite[i]) continue
    primes.push(i)
    for (let j = i * i; j <= limit; j += i) composite[j] = 1
  }
  return primes
}

function pollardRho(n, budget) {
  if (n % 2n === 0n) return 2n
  for (let c = 1n; c < 20n; c++) {
    let x = 2n, y = 2n, d = 1n
    const f = v => (v * v + c) % n
    while (d === 1n && budget.left-- > 0) {
      x = f(x); y = f(f(y))
      d = gcd(x > y ? x - y : y - x, n)
    }
    if (d !== n && d !== 1n) return d
    if (budget.left <= 0) return null
  }
  return null
}

/**
 * Prime factorization as [{ p, e }] in increasing order. Trial division up to 10⁶, then Pollard's rho
 * within a fixed step budget; `complete` is false when a cofactor could not be split.
 */
export function factorize(n, { maxSteps = 2_000_000 } = {}) {
  if (n < 1n) throw new Error('Factorize a positive whole number.')
  const factors = new Map()
  const add = (p, e = 1) => factors.set(p, (factors.get(p) ?? 0) + e)
  let rest = n, complete = true
  for (const p of SMALL_PRIMES) while (rest % p === 0n) { add(p); rest /= p }
  for (let p = 101n; p <= 1_000_000n && p * p <= rest; p += 2n) while (rest % p === 0n) { add(p); rest /= p }
  const stack = rest > 1n ? [rest] : []
  const budget = { left: maxSteps }
  while (stack.length) {
    const m = stack.pop()
    if (isProbablePrime(m)) { add(m); continue }
    const d = pollardRho(m, budget)
    if (d === null) { add(m); complete = false; continue }
    stack.push(d, m / d)
  }
  return { factors: [...factors].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([p, e]) => ({ p, e })), complete }
}

/** "2^4 × 3 × 5 × 13" */
export const formatFactors = factors => (factors.length ? factors.map(({ p, e }) => (e > 1 ? `${p}^${e}` : `${p}`)).join(' × ') : '1')

/** Euler's totient φ(n) from the factorization: n · Π (1 − 1/p). */
export function totient(n) {
  if (n < 1n) throw new Error('φ(n) is defined for positive n.')
  const { factors, complete } = factorize(n)
  if (!complete) throw new Error('This number could not be factored within the step budget, so φ(n) is unknown here.')
  return factors.reduce((phi, { p, e }) => phi * (p - 1n) * p ** BigInt(e - 1), 1n)
}

/**
 * Chinese remainder theorem for pairwise coprime moduli. Returns { x, modulus, steps } with
 * x ≡ r_i (mod m_i) for every i and 0 ≤ x < Π m_i.
 */
export function crt(residues, moduli) {
  if (residues.length !== moduli.length || !residues.length) throw new Error('Give one residue per modulus.')
  const M = moduli.reduce((product, m) => {
    if (m <= 1n) throw new Error('Every modulus must be at least 2.')
    return product * m
  }, 1n)
  for (let i = 0; i < moduli.length; i++) {
    for (let j = i + 1; j < moduli.length; j++) {
      if (gcd(moduli[i], moduli[j]) !== 1n) throw new Error(`Moduli ${moduli[i]} and ${moduli[j]} share a factor; this calculator needs pairwise coprime moduli.`)
    }
  }
  const steps = moduli.map((m, i) => {
    const Mi = M / m
    const inverse = modInverse(Mi, m)
    return { residue: mod(residues[i], m), modulus: m, Mi, inverse, term: mod(residues[i], m) * Mi * inverse }
  })
  return { x: mod(steps.reduce((sum, step) => sum + step.term, 0n), M), modulus: M, steps }
}

/** Digits of n in base 2-36 (lowercase). */
export function toBase(n, base) {
  if (!Number.isInteger(base) || base < 2 || base > 36) throw new Error('The base must be 2-36.')
  return n.toString(base)
}

/** Parses digits in base 2-36. */
export function fromBase(text, base) {
  if (!Number.isInteger(base) || base < 2 || base > 36) throw new Error('The base must be 2-36.')
  const clean = String(text).trim().toLowerCase().replace(/^(0x|0b|0o)/, '').replace(/[_\s]/g, '')
  const negative = clean.startsWith('-')
  const digits = negative ? clean.slice(1) : clean
  if (!digits) throw new Error('Enter a number.')
  let value = 0n
  for (const char of digits) {
    const digit = parseInt(char, 36)
    if (Number.isNaN(digit) || digit >= base) throw new Error(`"${char}" is not a base-${base} digit.`)
    value = value * BigInt(base) + BigInt(digit)
  }
  if (bitLength(value) > MAX_BITS) throw new Error(`The number is larger than ${MAX_BITS} bits.`)
  return negative ? -value : value
}

/** Big-endian bytes of a non-negative integer. */
export function toBytes(n) {
  if (n < 0n) throw new Error('Only non-negative numbers have a byte encoding here.')
  let hex = n.toString(16)
  if (hex.length % 2) hex = `0${hex}`
  return Uint8Array.from(hex.match(/../g) ?? ['00'], pair => parseInt(pair, 16))
}

/** Uniform random integer in [0, n) from a byte source (rejection sampling, no modulo bias). */
export function randomBelow(n, randomBytes) {
  if (n <= 0n) throw new Error('The bound must be positive.')
  const bits = bitLength(n - 1n) || 1
  const bytes = Math.ceil(bits / 8)
  const mask = (1n << BigInt(bits)) - 1n
  for (let attempt = 0; attempt < 1000; attempt++) {
    const value = [...randomBytes(bytes)].reduce((acc, byte) => (acc << 8n) | BigInt(byte), 0n) & mask
    if (value < n) return value
  }
  throw new Error('The random source did not produce a value in range.')
}

/** A random probable prime with exactly `bits` bits (teaching sizes: 8-512 bits). */
export function randomPrime(bits, randomBytes) {
  if (!Number.isInteger(bits) || bits < 3 || bits > 512) throw new Error('Choose 3-512 bits.')
  const low = 1n << BigInt(bits - 1)
  for (let attempt = 0; attempt < 100000; attempt++) {
    const candidate = (low + randomBelow(low, randomBytes)) | 1n
    if (candidate >= low && isProbablePrime(candidate)) return candidate
  }
  throw new Error('No prime found; try again.')
}

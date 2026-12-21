/**
 * Shamir's secret sharing over a prime field (tool `secret-sharing`): a polynomial of degree k − 1 with
 * the secret as constant term, shares (i, f(i)), Lagrange interpolation at 0 with a per-term trace, and
 * the perfect-secrecy demonstration: fewer than k shares fit a polynomial for every candidate secret.
 * BigInt arithmetic, explicit or seeded coefficients. Teaching code: no share verification (VSS).
 */
import { bitLength, isProbablePrime, mod, modInverse } from './math.js'

export const MAX_PRIME_BITS = 128
export const MIN_THRESHOLD = 2
export const MAX_THRESHOLD = 8
export const MAX_SHARES = 12

/** Checks the field and sizes; returns an error string or null. */
export function checkSharing({ secret, prime, threshold, shares }) {
  if (prime < 3n || !isProbablePrime(prime)) return `The field size ${prime} is not an odd prime.`
  if (bitLength(prime) > MAX_PRIME_BITS) return `The prime has ${bitLength(prime)} bits; this lab allows at most ${MAX_PRIME_BITS}.`
  if (secret < 0n || secret >= prime) return `The secret must satisfy 0 ≤ secret < ${prime} (an element of the field).`
  if (!Number.isInteger(threshold) || threshold < MIN_THRESHOLD || threshold > MAX_THRESHOLD) return `The threshold k must be ${MIN_THRESHOLD}-${MAX_THRESHOLD}.`
  if (!Number.isInteger(shares) || shares < threshold || shares > MAX_SHARES) return `The number of shares n must be between k = ${threshold} and ${MAX_SHARES}.`
  if (BigInt(shares) >= prime) return `The prime must be larger than n = ${shares}, so every share has its own x = 1…n.`
  return null
}

/**
 * Coefficients [a₀ = secret, a₁, …, a_(k−1)]. `coefficients` (a₁…a_(k−1)) are used as given; otherwise
 * they are drawn from `rng` (seeded generator with bigBelow) with a non-zero leading coefficient so the
 * degree is exactly k − 1.
 */
export function makePolynomial({ secret, prime, threshold, coefficients = null, rng = null }) {
  if (coefficients) {
    if (coefficients.length !== threshold - 1) throw new Error(`Give k − 1 = ${threshold - 1} coefficients a₁…a_${threshold - 1}.`)
    for (const a of coefficients) if (a < 0n || a >= prime) throw new Error(`Every coefficient must be in 0…${prime - 1n}.`)
    return [secret, ...coefficients]
  }
  if (!rng) throw new Error('Seeded coefficients need a generator.')
  const drawn = []
  for (let i = 1; i < threshold; i++) {
    let a = rng.bigBelow(prime)
    for (let attempt = 0; i === threshold - 1 && a === 0n && attempt < 64; attempt++) a = rng.bigBelow(prime)
    if (i === threshold - 1 && a === 0n) a = 1n
    drawn.push(a)
  }
  return [secret, ...drawn]
}

/** f(x) mod prime by Horner's rule. */
export function evaluate(coefficients, x, prime) {
  let value = 0n
  for (let i = coefficients.length - 1; i >= 0; i--) value = mod(value * x + coefficients[i], prime)
  return value
}

/** Shares (i, f(i)) for i = 1…n. */
export function makeShares(coefficients, n, prime) {
  return Array.from({ length: n }, (_, i) => ({ x: BigInt(i + 1), y: evaluate(coefficients, BigInt(i + 1), prime) }))
}

/**
 * Lagrange interpolation at 0: secret = Σ y_j·λ_j with λ_j = Π_(m≠j) x_m / (x_m − x_j) mod prime.
 * Returns the value and one term per point (numerator, denominator, inverse, λ, term, running sum).
 */
export function lagrangeAtZero(points, prime) {
  if (!points.length) throw new Error('Interpolation needs at least one share.')
  const xs = new Set(points.map(point => mod(point.x, prime)))
  if (xs.size !== points.length) throw new Error('Every share must have a different x.')
  let running = 0n
  const terms = points.map((point, j) => {
    let numerator = 1n, denominator = 1n
    points.forEach((other, m) => {
      if (m === j) return
      numerator = mod(numerator * other.x, prime)
      denominator = mod(denominator * (other.x - point.x), prime)
    })
    const inverse = modInverse(denominator, prime)
    const lambda = mod(numerator * inverse, prime)
    const term = mod(point.y * lambda, prime)
    running = mod(running + term, prime)
    return { x: point.x, y: point.y, numerator, denominator, inverse, lambda, term, running }
  })
  return { secret: running, terms }
}

/** Coefficients (a₀…a_(m−1)) of the unique polynomial of degree < m through m points, mod prime. */
export function interpolate(points, prime) {
  const size = points.length
  const result = Array(size).fill(0n)
  points.forEach((point, j) => {
    let basis = [1n]
    let denominator = 1n
    points.forEach((other, m) => {
      if (m === j) return
      const next = Array(basis.length + 1).fill(0n)
      basis.forEach((b, i) => {
        next[i] = mod(next[i] - other.x * b, prime)
        next[i + 1] = mod(next[i + 1] + b, prime)
      })
      basis = next
      denominator = mod(denominator * (point.x - other.x), prime)
    })
    const scale = mod(point.y * modInverse(denominator, prime), prime)
    for (let i = 0; i < size; i++) result[i] = mod(result[i] + basis[i] * scale, prime)
  })
  return result
}

/**
 * With fewer than k shares: for each candidate secret s′, the polynomial through (0, s′) and the given
 * shares (degree ≤ number of shares ≤ k − 1) and whether it reproduces every share. Every candidate fits,
 * which is why k − 1 shares reveal nothing about the secret.
 */
export function candidatePolynomials(points, prime, candidates) {
  return candidates.map(candidate => {
    const coefficients = interpolate([{ x: 0n, y: mod(candidate, prime) }, ...points], prime)
    return { secret: mod(candidate, prime), coefficients, consistent: points.every(point => evaluate(coefficients, point.x, prime) === mod(point.y, prime)) }
  })
}

/** "1234 + 166x + 94x²" (terms with zero coefficients omitted). */
export function formatPolynomial(coefficients) {
  const sup = n => String(n).replace(/\d/g, digit => '⁰¹²³⁴⁵⁶⁷⁸⁹'[digit])
  const terms = coefficients.map((a, i) => (i === 0 ? `${a}` : a === 0n ? null : `${a === 1n ? '' : a}x${i > 1 ? sup(i) : ''}`)).filter(Boolean)
  return terms.join(' + ') || '0'
}

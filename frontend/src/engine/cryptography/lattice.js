/**
 * Two-dimensional lattices and toy learning with errors for the `lattice` tool (course 26).
 *
 * Lattices: integer bases, the determinant (covolume), Lagrange–Gauss reduction (the 2-D case of
 * LLL), the Hadamard ratio, Babai's rounding with exact rational coordinates and the exact closest
 * vector by bounded enumeration. LWE: Regev's bit encryption over Z_q with seeded randomness, the
 * decryption rule, the error bound that guarantees correct decryption, failure rates and the
 * linear-algebra attack that works when there is no error. Teaching parameters only: nothing here
 * is secure, and nothing here is constant-time.
 */

import { seeded } from './random.js'

const MAX_REDUCTION_STEPS = 10_000

/** Parses "x,y" (optional parentheses) into two numbers. */
export function parseVector(text, { integer = false, name = 'The vector' } = {}) {
  const match = /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(String(text ?? ''))
  if (!match) throw new Error(`${name} must be two numbers separated by a comma, e.g. 5,1.`)
  const vector = [Number(match[1]), Number(match[2])]
  if (integer && !vector.every(Number.isInteger)) throw new Error(`${name} must have whole-number coordinates.`)
  return vector
}

export const dot = (u, v) => u[0] * v[0] + u[1] * v[1]
export const norm = v => Math.hypot(v[0], v[1])
/** det[b1; b2] = b1x·b2y − b1y·b2x; |det| is the area of the fundamental parallelogram. */
export const det = (b1, b2) => b1[0] * b2[1] - b1[1] * b2[0]

const big = v => v.map(x => {
  if (!Number.isSafeInteger(x)) throw new Error('Lattice bases need whole-number coordinates.')
  return BigInt(x)
})
const dotBig = (u, v) => u[0] * v[0] + u[1] * v[1]

/** ⌊a / b⌋ for BigInt (b ≠ 0). */
function floorDiv(a, b) {
  if (b < 0n) { a = -a; b = -b }
  const q = a / b
  return a % b !== 0n && a < 0n ? q - 1n : q
}

/** The integer nearest to a / b; ties go up (⌊a/b + 1/2⌋). */
export function roundDiv(a, b) {
  if (b === 0n) throw new Error('Division by zero.')
  if (b < 0n) { a = -a; b = -b }
  return floorDiv(2n * a + b, 2n * b)
}

/** Exact rational { n, d } (d > 0) of a decimal number or decimal string. */
function rational(x) {
  const text = typeof x === 'string' ? x.trim() : String(x)
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) {
    const value = Number(x)
    if (!Number.isFinite(value)) throw new Error('Coordinates must be finite numbers.')
    return { n: BigInt(Math.round(value * 1e9)), d: 1_000_000_000n }
  }
  const decimals = match[3] ?? ''
  return { n: BigInt(match[2] + decimals) * (match[1] ? -1n : 1n), d: 10n ** BigInt(decimals.length) }
}

/** Target as integers over one common denominator: t = (X, Y) / den. */
function exactTarget(target) {
  const [tx, ty] = target.map(rational)
  return { X: tx.n * ty.d, Y: ty.n * tx.d, den: tx.d * ty.d }
}

/**
 * Lagrange–Gauss reduction. Repeatedly subtracts the nearest-integer multiple μ = ⌊⟨b1,b2⟩/⟨b1,b1⟉⌉
 * of the shorter vector from the longer one and swaps, until the second vector is no shorter than
 * the first. Exact integer arithmetic (ties of μ round up). Each step records μ and the basis after
 * the subtraction; `swapped` says whether the input order was changed first.
 */
export function gaussReduce(b1, b2) {
  let u = big(b1), v = big(b2)
  if (u[0] * v[1] - u[1] * v[0] === 0n) throw new Error('The basis vectors are linearly dependent (determinant 0).')
  const swapped = dotBig(u, u) > dotBig(v, v)
  if (swapped) [u, v] = [v, u]
  const steps = []
  for (let i = 0; i < MAX_REDUCTION_STEPS; i++) {
    const mu = roundDiv(dotBig(u, v), dotBig(u, u))
    v = [v[0] - mu * u[0], v[1] - mu * u[1]]
    steps.push({ mu: Number(mu), b1: u.map(Number), b2: v.map(Number) })
    if (dotBig(v, v) >= dotBig(u, u)) return { basis: [u.map(Number), v.map(Number)], steps, swapped }
    ;[u, v] = [v, u]
  }
  throw new Error('Lagrange–Gauss reduction did not finish within the step limit.')
}

/** Hadamard ratio (|det| / (|b1|·|b2|))^(1/2): 1 for an orthogonal basis, near 0 for a skewed one. */
export function hadamardRatio(b1, b2) {
  const area = Math.abs(det(b1, b2))
  if (!area) throw new Error('The basis vectors are linearly dependent (determinant 0).')
  return Math.sqrt(area / (norm(b1) * norm(b2)))
}

/**
 * Babai's rounding: write the target in basis coordinates t = c1·b1 + c2·b2 (Cramer's rule, exact
 * rationals), round each coefficient to the nearest integer (ties up) and map back to the lattice.
 */
export function babaiRound(b1, b2, target) {
  const [b1x, b1y] = big(b1), [b2x, b2y] = big(b2)
  const D = b1x * b2y - b1y * b2x
  if (D === 0n) throw new Error('The basis vectors are linearly dependent (determinant 0).')
  const { X, Y, den } = exactTarget(target)
  const n1 = X * b2y - Y * b2x
  const n2 = b1x * Y - b1y * X
  const k1 = roundDiv(n1, den * D), k2 = roundDiv(n2, den * D)
  const point = [k1 * b1x + k2 * b2x, k1 * b1y + k2 * b2y]
  const dx = X - point[0] * den, dy = Y - point[1] * den
  return {
    coefficients: [Number(n1) / Number(den * D), Number(n2) / Number(den * D)],
    rounded: [Number(k1), Number(k2)],
    point: point.map(Number),
    distance: Math.sqrt(Number(dx * dx + dy * dy)) / Number(den),
    distance2: Number(dx * dx + dy * dy) / Number(den * den),
  }
}

/** Integer coordinates of a lattice point in the basis (b1, b2), or null when it is not in the lattice. */
export function latticeCoordinates(b1, b2, point) {
  const [b1x, b1y] = big(b1), [b2x, b2y] = big(b2), [px, py] = big(point)
  const D = b1x * b2y - b1y * b2x
  if (D === 0n) throw new Error('The basis vectors are linearly dependent (determinant 0).')
  const n1 = px * b2y - py * b2x, n2 = b1x * py - b1y * px
  return n1 % D === 0n && n2 % D === 0n ? [Number(n1 / D), Number(n2 / D)] : null
}

/**
 * The lattice point closest to the target (exact). Starts from Babai's point in the reduced basis
 * at distance R; any closer point has reduced coordinates within R·|r2|/|det| and R·|r1|/|det| of
 * the target's, so a bounded enumeration of that box finds the closest one. Squared distances are
 * compared exactly.
 */
export function closestVector(b1, b2, target, { limit = 200_000 } = {}) {
  const { basis: [r1, r2] } = gaussReduce(b1, b2)
  const start = babaiRound(r1, r2, target)
  const { X, Y, den } = exactTarget(target)
  const distance2 = p => {
    const dx = X - BigInt(p[0]) * den, dy = Y - BigInt(p[1]) * den
    return dx * dx + dy * dy
  }
  let best = start.point, bestDistance = distance2(best)
  const area = Math.abs(det(r1, r2))
  const w1 = (start.distance * norm(r2)) / area + 1, w2 = (start.distance * norm(r1)) / area + 1
  const [c1, c2] = start.coefficients
  let candidates = 0
  for (let k1 = Math.floor(c1 - w1); k1 <= Math.ceil(c1 + w1); k1++) {
    for (let k2 = Math.floor(c2 - w2); k2 <= Math.ceil(c2 + w2); k2++) {
      if (++candidates > limit) throw new Error('The closest-vector search exceeded its bound.')
      const p = [k1 * r1[0] + k2 * r2[0], k1 * r1[1] + k2 * r2[1]]
      const d2 = distance2(p)
      if (d2 < bestDistance) { best = p; bestDistance = d2 }
    }
  }
  return { point: best, distance: Math.sqrt(Number(bestDistance)) / Number(den), distance2: Number(bestDistance) / Number(den * den), candidates }
}

/**
 * Lattice points inside [xMin, xMax] × [yMin, yMax], enumerated in the reduced basis (so the
 * coefficient box is tight). Stops at `limit` points.
 */
export function latticePointsInWindow(b1, b2, { xMin, xMax, yMin, yMax }, { limit = 4000, maxIterations = 100_000 } = {}) {
  const { basis: [r1, r2] } = gaussReduce(b1, b2)
  const D = det(r1, r2)
  const coefficients = ([x, y]) => [(x * r2[1] - y * r2[0]) / D, (r1[0] * y - r1[1] * x) / D]
  const corners = [[xMin, yMin], [xMin, yMax], [xMax, yMin], [xMax, yMax]].map(coefficients)
  const range = index => [Math.floor(Math.min(...corners.map(c => c[index]))) - 1, Math.ceil(Math.max(...corners.map(c => c[index]))) + 1]
  const [lo1, hi1] = range(0), [lo2, hi2] = range(1)
  const points = []
  let iterations = 0, truncated = false
  outer: for (let k1 = lo1; k1 <= hi1; k1++) {
    for (let k2 = lo2; k2 <= hi2; k2++) {
      if (++iterations > maxIterations) { truncated = true; break outer }
      const x = k1 * r1[0] + k2 * r2[0], y = k1 * r1[1] + k2 * r2[1]
      if (x < xMin || x > xMax || y < yMin || y > yMax) continue
      if (points.length >= limit) { truncated = true; break outer }
      points.push([x, y])
    }
  }
  return { points, truncated }
}

// ---------------------------------------------------------------------------------------------
// Learning with errors (Regev 2005), one bit per ciphertext
// ---------------------------------------------------------------------------------------------

export const LWE_LIMITS = Object.freeze({ maxN: 64, maxQ: 65_536, maxM: 256, maxBits: 1024, maxTrials: 20_000 })

const modq = (a, q) => ((a % q) + q) % q
const dotRow = (u, v) => u.reduce((sum, x, i) => sum + x * v[i], 0)

function checkLweParameters({ n, q, m, errorBound }) {
  const whole = (value, low, high, name) => {
    if (!Number.isInteger(value) || value < low || value > high) throw new Error(`${name} must be a whole number from ${low} to ${high}.`)
  }
  whole(n, 1, LWE_LIMITS.maxN, 'The dimension n')
  whole(q, 2, LWE_LIMITS.maxQ, 'The modulus q')
  whole(m, 1, LWE_LIMITS.maxM, 'The number of samples m')
  whole(errorBound, 0, Math.floor(q / 2), 'The error bound')
}

/** Derived seed for an independent seeded stream. */
export const subSeed = (seed, index) => ((Number(seed) >>> 0) ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0

/**
 * Key generation: secret s uniform in Z_q^n, A uniform in Z_q^(m×n), errors e uniform in
 * [−B, B], public b = A·s + e mod q. `rng` is a seeded generator from random.js.
 */
export function lweKeygen({ n, q, m, errorBound, rng }) {
  checkLweParameters({ n, q, m, errorBound })
  const s = Array.from({ length: n }, () => rng.int(q))
  const A = Array.from({ length: m }, () => Array.from({ length: n }, () => rng.int(q)))
  const e = Array.from({ length: m }, () => rng.int(2 * errorBound + 1) - errorBound)
  const b = A.map((row, i) => modq(dotRow(row, s) + e[i], q))
  return { n, q, m, errorBound, A, b, s, e }
}

/** Encrypts one bit: a random subset r ∈ {0,1}^m of the samples, u = rᵀA, v = rᵀb + bit·⌊q/2⌋ (mod q). */
export function lweEncrypt(key, bit, rng) {
  const { A, b, q, n, m } = key
  const r = Array.from({ length: m }, () => rng.int(2))
  const u = new Array(n).fill(0)
  let v = 0
  for (let i = 0; i < m; i++) {
    if (!r[i]) continue
    for (let j = 0; j < n; j++) u[j] += A[i][j]
    v += b[i]
  }
  return { r, u: u.map(x => modq(x, q)), v: modq(v + (bit ? Math.floor(q / 2) : 0), q) }
}

/** Representative of d mod q in (−q/2, q/2]. */
export const centered = (d, q) => {
  const r = modq(d, q)
  return r > Math.floor(q / 2) ? r - q : r
}

/** Decryption rule: 0 when the centered value is within q/4 of 0, otherwise 1. */
export const decodeBit = (d, q) => (4 * Math.abs(centered(d, q)) < q ? 0 : 1)

/** d = v − ⟨u, s⟩ mod q = Σ rᵢeᵢ + bit·⌊q/2⌋, then the rounding rule. */
export function lweDecrypt(s, ciphertext, q) {
  const d = modq(ciphertext.v - dotRow(ciphertext.u, s), q)
  return { d, centered: centered(d, q), bit: decodeBit(d, q) }
}

/**
 * The largest E such that every accumulated error |Σ rᵢeᵢ| ≤ E decrypts correctly for both bit
 * values (about q/4). Decryption is guaranteed when m·B ≤ E.
 */
export function lweSafeError(q) {
  if (!Number.isInteger(q) || q < 2 || q > LWE_LIMITS.maxQ) throw new Error('The modulus q is out of range.')
  const half = Math.floor(q / 2)
  for (let e = 1; e <= q; e++) {
    for (const bit of [0, 1]) {
      for (const sign of [1, -1]) {
        if (decodeBit(bit * half + sign * e, q) !== bit) return e - 1
      }
    }
  }
  return q
}

/** Encrypts and decrypts one bit: { bit (plaintext), decrypted, r, u, v, d, centered, noise, subset, ok }. */
function encryptAndCheck(key, bit, rng) {
  const ciphertext = lweEncrypt(key, bit, rng)
  const { d, centered: value, bit: decrypted } = lweDecrypt(key.s, ciphertext, key.q)
  const noise = ciphertext.r.reduce((sum, ri, i) => sum + ri * key.e[i], 0)
  const subset = ciphertext.r.reduce((sum, ri) => sum + ri, 0)
  return { ...ciphertext, bit, decrypted, d, centered: value, noise, subset, ok: decrypted === bit }
}

/**
 * One reproducible LWE experiment: key generation, `bits` random message bits encrypted and
 * decrypted, plus an estimate of the failure rate over `trials` further random bits under the same
 * key (an independent seeded stream).
 */
export function lweRun({ n, q, m, errorBound, bits, seed, trials = 0 }) {
  if (!Number.isInteger(bits) || bits < 1 || bits > LWE_LIMITS.maxBits) throw new Error(`Encrypt 1-${LWE_LIMITS.maxBits} bits.`)
  if (!Number.isInteger(trials) || trials < 0 || trials > LWE_LIMITS.maxTrials) throw new Error(`Use 0-${LWE_LIMITS.maxTrials} trials.`)
  const rng = seeded(seed)
  const key = lweKeygen({ n, q, m, errorBound, rng })
  const message = Array.from({ length: bits }, () => rng.int(2))
  const encryptions = message.map(bit => encryptAndCheck(key, bit, rng))
  const safeError = lweSafeError(q)
  let estimate = null
  if (trials) {
    const trialRng = seeded(subSeed(seed, 1))
    let failures = 0, worstNoise = 0
    for (let i = 0; i < trials; i++) {
      const result = encryptAndCheck(key, trialRng.int(2), trialRng)
      if (!result.ok) failures += 1
      worstNoise = Math.max(worstNoise, Math.abs(result.noise))
    }
    estimate = { trials, failures, rate: failures / trials, worstNoise }
  }
  return {
    key,
    message,
    encryptions,
    failures: encryptions.filter(item => !item.ok).length,
    safeError,
    worstCase: m * errorBound,
    guaranteed: m * errorBound <= safeError,
    estimate,
  }
}

/** Error bounds for a failure-rate sweep: 0 … ⌊q/2⌋, denser at the small end. */
export function sweepBounds(q) {
  const half = Math.floor(q / 2)
  const fractions = [0, 0.01, 0.02, 0.04, 0.06, 0.08, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1]
  return [...new Set(fractions.map(f => Math.round(half * f)))].sort((a, b) => a - b)
}

/**
 * Failure rate as the error bound grows: for each bound a fresh key (seeded per bound) and `trials`
 * random bits. Returns rows { errorBound, worstCase, guaranteed, failures, trials, rate }.
 */
export function lweFailureSweep({ n, q, m, seed, trials = 400, bounds = sweepBounds(q) }) {
  if (!Number.isInteger(trials) || trials < 1 || trials > LWE_LIMITS.maxTrials) throw new Error(`Use 1-${LWE_LIMITS.maxTrials} trials.`)
  if (bounds.length > 40) throw new Error('Sweep at most 40 error bounds.')
  const safeError = lweSafeError(q)
  return bounds.map((errorBound, index) => {
    const rng = seeded(subSeed(seed, 100 + index))
    const key = lweKeygen({ n, q, m, errorBound, rng })
    let failures = 0
    for (let i = 0; i < trials; i++) if (!encryptAndCheck(key, rng.int(2), rng).ok) failures += 1
    return { errorBound, worstCase: m * errorBound, guaranteed: m * errorBound <= safeError, failures, trials, rate: failures / trials }
  })
}

function isSmallPrime(q) {
  if (q < 2) return false
  for (let d = 2; d * d <= q; d++) if (q % d === 0) return false
  return true
}

function inverseMod(a, q) {
  let [r0, r1, s0, s1] = [modq(a, q), q, 1, 0]
  while (r1) {
    const k = Math.floor(r0 / r1)
    ;[r0, r1] = [r1, r0 - k * r1]
    ;[s0, s1] = [s1, s0 - k * s1]
  }
  return r0 === 1 ? modq(s0, q) : null
}

/**
 * The attack that LWE's error defeats: Gaussian elimination over Z_q (q prime) on b = A·s. Without
 * errors it returns the secret; with errors it returns a vector that fits n equations exactly and
 * leaves large residuals on the others. Residuals are centered values of b − A·s'.
 */
export function solveLinear(A, b, q) {
  if (!isSmallPrime(q)) return { solved: false, reason: `q = ${q} is not prime, so Z_q is not a field and plain elimination does not apply.` }
  const n = A[0]?.length ?? 0
  const rows = A.map((row, i) => [...row.map(x => modq(x, q)), modq(b[i], q)])
  const pivots = []
  for (let col = 0, rank = 0; col < n && rank < rows.length; col++) {
    const pivot = rows.findIndex((row, i) => i >= rank && row[col] !== 0)
    if (pivot < 0) continue
    ;[rows[rank], rows[pivot]] = [rows[pivot], rows[rank]]
    const inverse = inverseMod(rows[rank][col], q)
    rows[rank] = rows[rank].map(x => modq(x * inverse, q))
    for (let i = 0; i < rows.length; i++) {
      if (i === rank || rows[i][col] === 0) continue
      const factor = rows[i][col]
      rows[i] = rows[i].map((x, j) => modq(x - factor * rows[rank][j], q))
    }
    pivots.push(col)
    rank += 1
  }
  if (pivots.length < n) return { solved: false, reason: `The samples have rank ${pivots.length} < n = ${n}; more samples are needed.` }
  const s = new Array(n).fill(0)
  pivots.forEach((col, i) => { s[col] = rows[i][n] })
  const residuals = A.map((row, i) => centered(b[i] - dotRow(row, s), q))
  return { solved: true, s, residuals, consistent: residuals.every(value => value === 0) }
}

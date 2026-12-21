/**
 * Number theory explorer (tool `number-theory`, course 5): a trial-division trace, φ(n) from the
 * factorization, the square-and-multiply table, the Fermat test with Carmichael numbers (Korselt's
 * criterion), Euler's theorem and the Chinese remainder theorem with its steps. Builds on math.js.
 */

import { crt, factorize, gcd, isProbablePrime, mod, modInverse, modPowSteps, toBigInt } from './math.js'

/** Largest n the explorer shows as a full trial-division trace (beyond it Pollard's rho from math.js finishes the job). */
export const TRIAL_DIVISION_LIMIT = 10n ** 15n
/** Step budget for Pollard's rho on larger inputs, so one run stays interactive. */
export const POLLARD_STEPS = 150_000
export const MAX_LIST = 8

/** Integer square root ⌊√n⌋ (Newton's method). */
export function isqrt(n) {
  if (n < 0n) throw new Error('Square roots of negative numbers are not integers.')
  if (n < 2n) return n
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) >> 1n
    if (y >= x) return x
    x = y
  }
}

/** Number of trial-division candidates ≤ x: 2, then the odd numbers 3, 5, 7, … */
export const candidatesUpTo = x => (x < 2n ? 0n : x === 2n ? 1n : 1n + (x - 1n) / 2n)
const candidatesBetween = (low, high) => (high < low ? 0n : candidatesUpTo(high) - candidatesUpTo(low - 1n))
const nextCandidate = p => (p === 2n ? 3n : p + 2n)
const firstCandidateAbove = x => (x < 2n ? 2n : x === 2n ? 3n : x % 2n === 0n ? x + 1n : x + 2n)
const lastCandidateBelow = p => (p <= 3n ? 2n : p % 2n === 0n ? p - 1n : p - 2n)

/** Prime factorization with a flag for inputs beyond the trial-division display limit. */
export function factorInfo(n) {
  if (n < 1n) throw new Error('Factor a positive whole number.')
  const trial = n <= TRIAL_DIVISION_LIMIT
  const { factors, complete } = factorize(n, { maxSteps: trial ? 2_000_000 : POLLARD_STEPS })
  return { factors, complete, trial }
}

/**
 * The trace of trial division on n: candidates d = 2, 3, 5, 7, 9, … are tried while d² ≤ rest and every
 * factor found is divided out; when d² > rest, the rest is prime. The steps are derived from the known
 * factorization, so the trace is exact without looping over every candidate up to √n.
 * @param {bigint} n
 * @param {{ p: bigint, e: number }[]} factors complete factorization in increasing order
 */
export function trialDivisionTrace(n, factors) {
  const steps = []
  let rest = n, d = 2n, tried = 0n
  for (const { p, e } of factors) {
    if (p * p <= rest) {
      const failing = candidatesBetween(d, p - 1n)
      if (failing > 0n) steps.push({ kind: 'skip', from: d, to: lastCandidateBelow(p), count: failing, rest })
      const after = rest / p ** BigInt(e)
      steps.push({ kind: 'divide', p, e, before: rest, after })
      tried += failing + 1n
      rest = after
      d = nextCandidate(p)
    } else {
      const stop = firstCandidateAbove(isqrt(rest)) > d ? firstCandidateAbove(isqrt(rest)) : d
      const failing = candidatesBetween(d, stop - 1n)
      if (failing > 0n) steps.push({ kind: 'skip', from: d, to: lastCandidateBelow(stop), count: failing, rest })
      steps.push({ kind: 'prime', p: rest, stop })
      tried += failing
      rest = 1n
      return { steps, tried }
    }
  }
  steps.push({ kind: 'done', stop: d })
  return { steps, tried }
}

/** Candidates of a skip step as text: "5, 7, 9" or "5, 7, …, 997". */
export function candidateList(from, to, count) {
  if (count <= 6n) {
    const list = []
    for (let c = from; c <= to && list.length < 6; c = nextCandidate(c)) list.push(c)
    return list.join(', ')
  }
  return `${from}, ${nextCandidate(from)}, …, ${to}`
}

/** φ(n) from the factorization: Π p^(e−1)·(p − 1), with one row per prime power. */
export function totientFromFactors(factors) {
  const rows = factors.map(({ p, e }) => ({ p, e, power: p ** BigInt(e), phi: p ** BigInt(e - 1) * (p - 1n) }))
  return { phi: rows.reduce((product, row) => product * row.phi, 1n), rows }
}

/** φ(n) by counting 1 ≤ k ≤ n with gcd(k, n) = 1 (a cross-check for n ≤ 10,000). */
export function totientByCounting(n) {
  if (n > 10_000n) throw new Error('Counting is limited to n ≤ 10,000.')
  let count = 0n
  for (let k = 1n; k <= n; k++) if (gcd(k, n) === 1n) count += 1n
  return count
}

/**
 * base^exponent mod m as the square-and-multiply table: for each exponent bit (most significant
 * first) the square of the running value, the multiply by the base when the bit is 1, and the value.
 */
export function squareAndMultiply(base, exponent, m) {
  if (exponent < 0n) throw new Error('Use a non-negative exponent.')
  const { value, steps, multiplications } = modPowSteps(base, exponent, m)
  const b = mod(base, m)
  let previous = 1n % m
  const rows = steps.map(step => {
    const row = { bit: step.bit, square: (previous * previous) % m, multiply: step.bit ? step.value : null, value: step.value, base: b }
    previous = step.value
    return row
  })
  return { value, rows, multiplications, bits: exponent.toString(2) }
}

/** Fermat test a^(n−1) mod n: ≠ 1 proves n composite; = 1 means "probably prime" (or a liar). */
export function fermatTest(a, n) {
  if (n < 2n) throw new Error('The Fermat test needs n ≥ 2.')
  const power = squareAndMultiply(a, n - 1n, n)
  return { base: a, n, value: power.value, probablyPrime: power.value === 1n, gcd: gcd(a, n), rows: power.rows, prime: isProbablePrime(n) }
}

/** Fermat test for every base 2 … min(n − 2, maxBase): liars, witnesses and bases sharing a factor. */
export function fermatSurvey(n, maxBase = 30n) {
  const rows = []
  const prime = isProbablePrime(n)
  for (let a = 2n; a <= maxBase && a <= n - 2n; a++) {
    const value = squareAndMultiply(a, n - 1n, n).value
    const g = gcd(a, n)
    rows.push({ base: a, value, gcd: g, verdict: value !== 1n ? 'witness' : prime ? 'prime' : 'liar' })
  }
  return rows
}

/**
 * Korselt's criterion: a composite n is a Carmichael number iff it is squarefree and p − 1 divides
 * n − 1 for every prime p dividing n. Such n fool the Fermat test for every base coprime to n.
 */
export function korselt(n, factors) {
  const composite = factors.length > 1 || (factors.length === 1 && factors[0].e > 1)
  const squarefree = factors.every(({ e }) => e === 1)
  const rows = factors.map(({ p, e }) => ({ p, e, pMinus1: p - 1n, divides: (n - 1n) % (p - 1n) === 0n }))
  return { carmichael: composite && squarefree && n % 2n === 1n && rows.every(row => row.divides), composite, squarefree, rows }
}

/** Euler's theorem a^φ(n) ≡ 1 (mod n) for gcd(a, n) = 1, and the inverse a^(φ(n)−1) mod n. */
export function eulerTheorem(a, n, phi) {
  const g = gcd(a, n)
  if (g !== 1n) return { gcd: g, applies: false }
  const inverse = squareAndMultiply(a, phi - 1n, n)
  const power = (inverse.value * mod(a, n)) % n
  return { gcd: g, applies: true, phi, power, inverse: inverse.value, rows: inverse.rows, check: (mod(a, n) * inverse.value) % n, euclid: modInverse(a, n) }
}

/** Parses "2,3,2" (commas, semicolons or spaces) into 1-8 integers. */
export function parseList(text, name) {
  const parts = String(text ?? '').split(/[\s,;]+/).filter(Boolean)
  if (!parts.length) throw new Error(`${name}: enter at least one whole number.`)
  if (parts.length > MAX_LIST) throw new Error(`${name}: at most ${MAX_LIST} numbers.`)
  return parts.map(part => toBigInt(part, name))
}

/**
 * CRT with its steps (math.js `crt`), checked congruence by congruence. Returns `error` instead of
 * throwing when the moduli are not pairwise coprime or the lists differ in length.
 */
export function crtSolve(residues, moduli) {
  if (residues.length !== moduli.length) return { error: `Give one residue per modulus (${residues.length} residues, ${moduli.length} moduli).` }
  for (let i = 0; i < moduli.length; i++) {
    if (moduli[i] < 2n) return { error: `Every modulus must be at least 2 (got ${moduli[i]}).` }
    for (let j = i + 1; j < moduli.length; j++) {
      const g = gcd(moduli[i], moduli[j])
      if (g !== 1n) return { error: `Moduli ${moduli[i]} and ${moduli[j]} share the factor ${g}, so they are not pairwise coprime.`, pair: [moduli[i], moduli[j]], gcd: g }
    }
  }
  const { x, modulus, steps } = crt(residues, moduli)
  return { x, modulus, steps, checks: moduli.map((m, i) => ({ m, residue: mod(residues[i], m), value: x % m, ok: x % m === mod(residues[i], m) })) }
}

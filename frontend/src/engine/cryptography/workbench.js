/**
 * Mathematical workbench (tool `workbench`, course 2): number bases, modular arithmetic with steps,
 * Miller-Rabin rounds with witnesses, and integer parsing bounded to 2¹²⁸. Builds on math.js (BigInt).
 * Teaching code: correct and bounded, not constant-time.
 */

import { bitLength, egcd, euclidSteps, gcd, millerRabin, mod, modInverse, modPowSteps, toBigInt, toBytes } from './math.js'

export const MAX_VALUE = 2n ** 128n
export const BASES = Object.freeze([2, 8, 10, 16])
const PREFIX = { 2: /^0b/i, 8: /^0o/i, 16: /^0x/i }
const NAMES = { 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hexadecimal' }

/** The first 13 primes: Miller-Rabin with these bases is deterministic below 3.3 × 10²⁴. */
export const MR_BASES = Object.freeze([2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n])
export const MR_DETERMINISTIC_BELOW = 3317044064679887385961981n

/**
 * Parses a non-negative integer written in base 2, 8, 10 or 16. Only the prefix of that base is
 * accepted (0b, 0o, 0x); spaces and underscores group digits. Throws a message naming the bad digit.
 */
export function parseInBase(text, base) {
  if (!BASES.includes(base)) throw new Error('The base is 2, 8, 10 or 16.')
  let clean = String(text ?? '').trim().replace(/[\s_]/g, '')
  if (PREFIX[base]) clean = clean.replace(PREFIX[base], '')
  if (!clean) throw new Error('Enter a number.')
  if (clean.startsWith('-')) throw new Error('Enter a non-negative number.')
  let value = 0n
  for (const char of clean.toLowerCase()) {
    const digit = parseInt(char, 16)
    if (Number.isNaN(digit) || digit >= base) throw new Error(`"${char}" is not a ${NAMES[base]} digit (base ${base} uses ${base === 16 ? '0-9 and a-f' : `0-${base - 1}`}).`)
    value = value * BigInt(base) + BigInt(digit)
    if (value > MAX_VALUE) throw new Error('The workbench handles integers up to 2¹²⁸.')
  }
  return value
}

/**
 * Parses an integer field (decimal, or 0x / 0b prefixed) and checks |value| ≤ 2¹²⁸ and the given bounds.
 * @returns {bigint}
 */
export function parseInteger(text, name, { min = -MAX_VALUE, max = MAX_VALUE } = {}) {
  const value = toBigInt(text, name)
  if (value < -MAX_VALUE || value > MAX_VALUE) throw new Error(`${name} must be between −2¹²⁸ and 2¹²⁸.`)
  if (value < min) throw new Error(`${name} must be at least ${min}.`)
  if (value > max) throw new Error(`${name} must be at most ${max === MAX_VALUE ? '2¹²⁸' : max}.`)
  return value
}

const group = (text, size) => text.replace(new RegExp(`\\B(?=(.{${size}})+$)`, 'g'), ' ')

/** Binary, octal, decimal, hex and big-endian bytes of a non-negative integer. */
export function conversions(value) {
  if (value < 0n) throw new Error('Conversions need a non-negative number.')
  const bytes = toBytes(value)
  return {
    binary: value.toString(2),
    octal: value.toString(8),
    decimal: value.toString(10),
    hex: value.toString(16),
    bytes: Array.from(bytes, byte => byte.toString(16).padStart(2, '0')),
    bitLength: bitLength(value),
    byteLength: bytes.length,
    grouped: { binary: group(value.toString(2), 4), decimal: group(value.toString(10), 3), hex: group(value.toString(16), 2) },
  }
}

/** Repeated division by `base`: rows of value, quotient and remainder; the remainders read bottom-up are the digits. */
export function divisionSteps(value, base = 2) {
  if (value < 0n) throw new Error('Repeated division needs a non-negative number.')
  const b = BigInt(base)
  const rows = []
  let current = value
  do {
    const quotient = current / b, remainder = current % b
    rows.push({ value: current, quotient, remainder, digit: remainder.toString(base) })
    current = quotient
  } while (current > 0n && rows.length < 200)
  return rows
}

/** Place values of digits written in `base`: digit × base^position, most significant first. */
export function placeValues(value, base) {
  const digits = value.toString(base)
  return [...digits].map((digit, i) => {
    const position = digits.length - 1 - i
    const weight = BigInt(base) ** BigInt(position)
    return { digit, position, weight, contribution: BigInt(parseInt(digit, 16)) * weight }
  })
}

const OPERATORS = { add: '+', sub: '−', mul: '×', pow: '^', div: '÷' }

/**
 * a op b (mod m) with its steps. Division multiplies by the inverse of b and reports `error` (and no
 * value) when gcd(b, m) ≠ 1. Powers use square-and-multiply; a negative exponent needs the inverse of a.
 */
export function modularOperation(a, b, m, op) {
  if (m < 2n) throw new Error('The modulus must be at least 2.')
  if (!OPERATORS[op]) throw new Error('The operation is add, sub, mul, pow or div.')
  const ra = mod(a, m), rb = mod(b, m)
  const steps = [{ label: 'Reduce a', expression: `${a} mod ${m}`, value: ra }]
  if (op !== 'pow') steps.push({ label: 'Reduce b', expression: `${b} mod ${m}`, value: rb })
  if (op === 'add' || op === 'sub' || op === 'mul') {
    const raw = op === 'add' ? ra + rb : op === 'sub' ? ra - rb : ra * rb
    const value = mod(raw, m)
    steps.push({ label: op === 'add' ? 'Add' : op === 'sub' ? 'Subtract' : 'Multiply', expression: `${ra} ${OPERATORS[op]} ${rb}`, value: raw })
    steps.push({ label: 'Reduce mod m', expression: `${raw} mod ${m}`, value })
    return { op, value, steps }
  }
  if (op === 'pow') {
    let base = ra
    let exponent = b
    if (b < 0n) {
      const inverse = modInverse(a, m)
      if (inverse === null) return { op, value: null, steps, error: `a = ${a} has no inverse modulo ${m} because gcd(a, m) = ${gcd(a, m)} ≠ 1, so a negative power is undefined.`, gcd: gcd(a, m) }
      steps.push({ label: 'Invert a for the negative exponent', expression: `${a}⁻¹ mod ${m}`, value: inverse })
      base = inverse
      exponent = -b
    }
    const power = modPowSteps(base, exponent, m)
    steps.push({ label: 'Square-and-multiply', expression: `${base}^${exponent} mod ${m}`, value: power.value })
    return { op, value: power.value, steps, powSteps: power.steps, multiplications: power.multiplications }
  }
  const extended = egcd(rb, m)
  if (extended.gcd !== 1n) {
    return { op, value: null, steps, egcd: extended, gcd: extended.gcd, error: `b = ${b} has no inverse modulo ${m} because gcd(b, m) = ${extended.gcd} ≠ 1, so a ÷ b is undefined.` }
  }
  const inverse = mod(extended.x, m)
  steps.push({ label: 'Inverse of b (extended Euclid)', expression: `${rb}⁻¹ mod ${m}`, value: inverse })
  steps.push({ label: 'Multiply a by b⁻¹', expression: `${ra} × ${inverse}`, value: ra * inverse })
  const value = mod(ra * inverse, m)
  steps.push({ label: 'Reduce mod m', expression: `${ra * inverse} mod ${m}`, value })
  return { op, value, steps, egcd: extended, inverse }
}

/** Euclid's table and the extended table with Bézout coefficients for a and b. */
export function gcdTables(a, b) {
  const euclid = euclidSteps(a, b)
  const extended = egcd(a < 0n ? -a : a, b < 0n ? -b : b)
  const sa = a < 0n ? -extended.x : extended.x
  const tb = b < 0n ? -extended.y : extended.y
  return { gcd: euclid.gcd, euclid: euclid.rows, extended: extended.rows, x: sa, y: tb }
}

/**
 * Miller-Rabin rounds for odd n ≥ 5 with each base in `bases` below n − 1: n − 1 = 2^s · d, x = a^d mod n,
 * then up to s − 1 squarings. A base is a witness (n composite) if x ≠ 1 and the sequence never reaches
 * n − 1 (squaring stops early at 1, which exposes a square root of 1 other than ±1); otherwise n passes
 * that base. Every listed base is run, even after a witness, so learners see which bases lie. The verdict
 * comes from math.js (25 bases).
 */
export function millerRabinRounds(n, bases = MR_BASES) {
  const verdict = millerRabin(n)
  if (n < 5n || n % 2n === 0n) return { n, verdict, d: null, s: null, rounds: [] }
  let d = n - 1n, s = 0
  while ((d & 1n) === 0n) { d >>= 1n; s += 1 }
  const rounds = []
  for (const a of bases) {
    if (a >= n - 1n) break
    const sequence = [modPowSteps(a, d, n).value]
    let passed = sequence[0] === 1n || sequence[0] === n - 1n
    let rootOfOne = null
    for (let i = 1; i < s && !passed; i++) {
      const next = (sequence[i - 1] * sequence[i - 1]) % n
      sequence.push(next)
      if (next === n - 1n) passed = true
      // Reaching 1 from x ≠ ±1 finds a square root of 1 other than ±1: n is composite, stop squaring.
      else if (next === 1n) { rootOfOne = sequence[i - 1]; break }
    }
    rounds.push({ base: a, sequence, witness: !passed, rootOfOne, sharesFactor: gcd(a, n) !== 1n })
  }
  return { n, verdict, d, s, rounds }
}

/**
 * Randomness lab (tool `randomness`, course 6): weak generators (LCG, clock-seeded LCG, middle-square,
 * xorshift32) next to a CSPRNG, the statistics of their bytes, and the two attacks that matter in
 * practice: predicting the next outputs from one observed output, and recovering a seed. Builds on
 * random.js; secure bytes are injected (crypto.getRandomValues in the lab), so this module stays pure.
 */

import { byteHistogram, chiSquaredUniform, findCycle, lcgSequence, longestRun, lowBits, middleSquare, predictLcg, recoverTimeSeed, shannonEntropy, xorshift32 } from './random.js'
import { gcd, mod, modInverse } from './math.js'

export const GENERATORS = Object.freeze(['lcg', 'time-seeded', 'middle-square', 'xorshift', 'csprng'])
export const MAX_SAMPLES = 65_536
export const MAX_CLOCK_WINDOW = 86_400
export const MIDDLE_SQUARE_RANGE = 10_000n
export const XORSHIFT_RANGE = 2n ** 32n
/** χ² critical values for 15 degrees of freedom (16 bins): p = 0.01 and p = 0.001. */
export const CHI2_16_BINS = Object.freeze({ p01: 30.578, p001: 37.697 })

/** The hidden clock seed of the time-seeded generator: clockStart + (seed mod clockWindow). */
export const hiddenClockSeed = ({ seed, clockStart, clockWindow }) => clockStart + (seed % clockWindow)

/** Bytes from integer outputs in [0, range): ⌊v · 256 / range⌋ (the top 8 bits when range is a power of two). */
export function bytesFromValues(values, range) {
  const r = BigInt(range)
  return Uint8Array.from(values, value => Number((BigInt(value) * 256n) / r))
}

/** 32-bit big-endian words from bytes (CSPRNG output viewed as integers). */
export function wordsFromBytes(bytes) {
  const words = []
  for (let i = 0; i + 4 <= bytes.length; i += 4) words.push(BigInt(((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0))
  return words
}

function checkSettings({ generator, samples }) {
  if (!GENERATORS.includes(generator)) throw new Error('Unknown generator.')
  if (!Number.isInteger(samples) || samples < 1 || samples > MAX_SAMPLES) throw new Error(`Draw 1-${MAX_SAMPLES.toLocaleString('en-US')} samples.`)
}

/** Initial state X₀ of a deterministic generator. */
export function initialState(settings) {
  const { generator, seed, lcgM } = settings
  if (generator === 'lcg') return mod(BigInt(seed), BigInt(lcgM))
  if (generator === 'time-seeded') return mod(BigInt(hiddenClockSeed(settings)), BigInt(lcgM))
  if (generator === 'middle-square') return BigInt(seed) % MIDDLE_SQUARE_RANGE
  if (generator === 'xorshift') return BigInt((Number(seed) >>> 0) || 1)
  throw new Error('The CSPRNG has no reproducible state.')
}

/** `count` outputs X₁ … X_count of a deterministic generator (BigInt) and their range. */
export function outputs(settings, count) {
  const { generator, lcgA, lcgC, lcgM } = settings
  const state = initialState(settings)
  switch (generator) {
    case 'lcg':
    case 'time-seeded': return { values: lcgSequence(lcgA, lcgC, lcgM, state, count), range: BigInt(lcgM), state }
    case 'middle-square': return { values: middleSquare(state, count), range: MIDDLE_SQUARE_RANGE, state }
    default: return { values: xorshift32(Number(state), count).map(BigInt), range: XORSHIFT_RANGE, state }
  }
}

/** Byte statistics: 16-bin histogram, entropy, χ² against uniform, longest bit run. */
export function statistics(bytes) {
  const histogram = byteHistogram(bytes, 16)
  return {
    histogram,
    expectedPerBin: bytes.length / 16,
    entropy: shannonEntropy(bytes),
    chiSquared: chiSquaredUniform(histogram),
    longestRun: longestRun(bytes),
    expectedLongestRun: bytes.length ? Math.log2(bytes.length * 8) : 0,
    distinctBytes: new Set(bytes).size,
  }
}

/**
 * Draws `samples` outputs and their bytes. For the CSPRNG the bytes come from `randomBytes` and the
 * values are those bytes; nothing about them can be reproduced. `lowBits` lists the lowest bit of
 * X₀, X₁, … (the state first) for the deterministic generators.
 */
export function draw(settings, randomBytes) {
  checkSettings(settings)
  if (settings.generator === 'csprng') {
    if (typeof randomBytes !== 'function') throw new Error('The CSPRNG needs a secure random byte source.')
    const bytes = randomBytes(settings.samples)
    return { values: Array.from(bytes, BigInt), range: 256n, state: null, bytes, cycle: null, lowBits: lowBits(Array.from(bytes.subarray(0, 64), BigInt)) }
  }
  const { values, range, state } = outputs(settings, settings.samples)
  return { values, range, state, bytes: bytesFromValues(values, range), cycle: findCycle(values.map(String)), lowBits: lowBits([state, ...values.slice(0, 63)]) }
}

/** One step of a deterministic generator as text (for the Step trace). */
export function explainStep(settings, previous, next) {
  switch (settings.generator) {
    case 'lcg':
    case 'time-seeded': {
      const product = BigInt(settings.lcgA) * previous + BigInt(settings.lcgC)
      return `(${settings.lcgA} × ${previous} + ${settings.lcgC}) mod ${settings.lcgM} = ${product} mod ${settings.lcgM} = ${next}`
    }
    case 'middle-square': {
      const square = (previous * previous).toString().padStart(8, '0')
      return `${previous}² = ${square}; the middle four digits ${square.slice(2, 6)} give ${next}`
    }
    case 'xorshift': {
      const x = Number(previous) >>> 0
      const a = (x ^ (x << 13)) >>> 0
      const b = (a ^ (a >>> 17)) >>> 0
      const c = (b ^ (b << 5)) >>> 0
      return `x ⊕= x ≪ 13 → ${a}; x ⊕= x ≫ 17 → ${b}; x ⊕= x ≪ 5 → ${c}`
    }
    default: return ''
  }
}

/**
 * Prediction attack: the attacker sees one output and knows the algorithm and its constants. LCG,
 * middle-square and xorshift32 output their whole state, so the next outputs follow exactly. Against
 * the CSPRNG the attacker can only apply a guess (here the LCG formula) to the last 32-bit word.
 */
export function predictNext(settings, observed, count = 5) {
  const value = BigInt(observed)
  switch (settings.generator) {
    case 'lcg':
    case 'time-seeded': return predictLcg(settings.lcgA, settings.lcgC, settings.lcgM, value, count)
    case 'middle-square': return middleSquare(value, count)
    case 'xorshift': return xorshift32(Number(value), count).map(BigInt)
    default: return predictLcg(settings.lcgA, settings.lcgC, settings.lcgM, mod(value, BigInt(settings.lcgM)), count)
  }
}

const unshiftLeftXor = (y, shift) => {
  let x = y >>> 0
  for (let i = 0; i < 32; i += shift) x = (y ^ (x << shift)) >>> 0
  return x
}
const unshiftRightXor = (y, shift) => {
  let x = y >>> 0
  for (let i = 0; i < 32; i += shift) x = (y ^ (x >>> shift)) >>> 0
  return x
}

/** Inverse of one xorshift32 (13, 17, 5) step: the state that produced `output`. */
export function xorshiftPrevious(output) {
  let x = unshiftLeftXor(Number(output) >>> 0, 5)
  x = unshiftRightXor(x, 17)
  return unshiftLeftXor(x, 13)
}

/**
 * Recovers the clock seed of the time-seeded generator from its first two outputs by trying every
 * second of [clockStart, clockStart + clockWindow), in chunks with `pause()` between them.
 */
export async function recoverClockSeed(settings, firstOutputs, { pause = null, chunk = 4096 } = {}) {
  const { lcgA, lcgC, lcgM, clockStart, clockWindow } = settings
  if (!Number.isInteger(clockWindow) || clockWindow < 1 || clockWindow > MAX_CLOCK_WINDOW) throw new Error('Search 1-86,400 seconds.')
  let tried = 0
  for (let offset = 0; offset < clockWindow; offset += chunk) {
    const window = Math.min(chunk, clockWindow - offset)
    const found = recoverTimeSeed({ a: BigInt(lcgA), c: BigInt(lcgC), m: BigInt(lcgM), outputs: firstOutputs.slice(0, 2), start: clockStart + offset, window })
    tried += found.tried
    if (found.seed !== null) return { seed: found.seed, tried, window: clockWindow }
    if (pause) await pause()
  }
  return { seed: null, tried, window: clockWindow }
}

/**
 * Seed recovery for the other generators from their first two outputs: LCG X₀ = a⁻¹·(X₁ − c) mod m
 * when gcd(a, m) = 1; xorshift32 by inverting its step; middle-square by trying all 10,000 four-digit
 * seeds (several seeds can match). Returns { seeds, method, tried }.
 */
export function recoverSeed(settings, firstOutputs) {
  const [x1, x2] = firstOutputs.map(BigInt)
  if (settings.generator === 'lcg') {
    const a = BigInt(settings.lcgA), c = BigInt(settings.lcgC), m = BigInt(settings.lcgM)
    const inverse = modInverse(a, m)
    if (inverse === null) return { seeds: [], method: 'inverse', tried: 0, gcd: gcd(a, m) }
    return { seeds: [mod(inverse * (x1 - c), m)], method: 'inverse', tried: 1, inverse }
  }
  if (settings.generator === 'xorshift') return { seeds: [BigInt(xorshiftPrevious(x1))], method: 'invert', tried: 1 }
  if (settings.generator === 'middle-square') {
    const seeds = []
    for (let s = 0n; s < MIDDLE_SQUARE_RANGE; s++) {
      const [first, second] = middleSquare(s, 2)
      if (first === x1 && (x2 === undefined || second === x2)) seeds.push(s)
    }
    return { seeds, method: 'brute-force', tried: Number(MIDDLE_SQUARE_RANGE) }
  }
  throw new Error('Use recoverClockSeed for the time-seeded generator; a CSPRNG has no recoverable seed.')
}

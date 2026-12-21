/**
 * Side-channel models for the `side-channel` tool (course 22). Everything here is synthetic and
 * seeded: no real device is measured.
 *
 * Timing (the model of the course 22 companion): a comparison takes BASE + PER_BYTE × (bytes compared)
 * plus Gaussian noise. An early-exit comparison stops at the first differing byte, so a guess whose
 * next byte is right compares one more byte; a constant-time comparison always compares every byte.
 * The attacker recovers the secret byte by byte from mean times. The last byte changes no timing (every
 * guess then compares all bytes), so it is found by trying the 256 values and keeping the accepted one.
 * Welch's t-test between the matching guess and the other 255 guesses (|t| > 4.5, the TVLA threshold)
 * flags the leak.
 *
 * Power: the leakage of the first-round AES S-box output is HW(SBOX[p ⊕ k]) plus Gaussian noise
 * (optionally with a fresh Boolean mask per trace); correlation power analysis (CPA) correlates that
 * leakage with the Hamming-weight hypothesis of each of the 256 key guesses.
 *
 * What the model leaves out: caches, branch prediction, interrupts, frequency scaling, network and OS
 * jitter, word-wide comparisons, finding the point of interest in a real trace, and the probes,
 * oscilloscopes and trace alignment that real measurements need.
 */

import { SBOX } from './aes.js'
import { popcount } from './bytes.js'
import { seeded } from './random.js'

export const TIMING_MODEL = Object.freeze({ baseNs: 40, perByteNs: 6 })
export const TVLA_THRESHOLD = 4.5
export const LIMITS = Object.freeze({ secretBytes: 16, samples: 500, traces: 2000, noiseNs: 20, powerNoise: 4 })

/** Hamming weight of each S-box output: the hypothesis table of CPA. */
const SBOX_HW = Uint8Array.from(SBOX, value => popcount(value))

function mean(values) {
  let sum = 0
  for (const value of values) sum += value
  return sum / values.length
}

/** Sample variance (n − 1 in the denominator). */
function sampleVariance(values, m = mean(values)) {
  let sum = 0
  for (const value of values) sum += (value - m) ** 2
  return sum / (values.length - 1)
}

/**
 * Welch's t-test from group sizes, means and sample variances: t = (m₁ − m₂) / √(s₁²/n₁ + s₂²/n₂) with
 * the Welch–Satterthwaite degrees of freedom. Zero variance in both groups gives t = 0 for equal means
 * and ±Infinity otherwise (df = null).
 */
export function welchFromStats(nA, meanA, varA, nB, meanB, varB) {
  if (nA < 2 || nB < 2) throw new Error("Welch's t-test needs at least two values in each group.")
  const seA = varA / nA, seB = varB / nB
  const se = Math.sqrt(seA + seB)
  const diff = meanA - meanB
  if (!(se > 1e-12)) return { t: Math.abs(diff) < 1e-9 ? 0 : Math.sign(diff) * Infinity, df: null, meanA, meanB, varA, varB, nA, nB }
  const df = (seA + seB) ** 2 / (seA ** 2 / (nA - 1) + seB ** 2 / (nB - 1))
  return { t: diff / se, df, meanA, meanB, varA, varB, nA, nB }
}

/** Welch's t-test of two lists of values. */
export function welchT(a, b) {
  if (a.length < 2 || b.length < 2) throw new Error("Welch's t-test needs at least two values in each group.")
  const meanA = mean(a), meanB = mean(b)
  return welchFromStats(a.length, meanA, sampleVariance(a, meanA), b.length, meanB, sampleVariance(b, meanB))
}

/** Pearson correlation coefficient; 0 when either variable is constant. */
export function pearson(x, y) {
  if (x.length !== y.length || x.length < 2) throw new Error('Correlation needs two equal-length lists of at least two values.')
  const mx = mean(x), my = mean(y)
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < x.length; i++) {
    const dx = x[i] - mx, dy = y[i] - my
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy)
}

/** Number of leading bytes of `guess` equal to `secret`. */
export function matchingPrefix(guess, secret) {
  let i = 0
  while (i < secret.length && guess[i] === secret[i]) i++
  return i
}

/** Bytes an early-exit loop compares before it stops (all of them when the guess is right). */
export const bytesCompared = (guess, secret) => Math.min(matchingPrefix(guess, secret) + 1, secret.length)

/** Noise-free time (ns) of one comparison of `guess` against `secret`. */
export function comparisonTime(guess, secret, comparison = 'early-exit', model = TIMING_MODEL) {
  const bytes = comparison === 'constant-time' ? secret.length : bytesCompared(guess, secret)
  return model.baseNs + model.perByteNs * bytes
}

function checkTimingInputs(secret, noise, samples) {
  if (!(secret instanceof Uint8Array) || secret.length < 1 || secret.length > LIMITS.secretBytes) throw new Error(`The secret must be 1-${LIMITS.secretBytes} bytes.`)
  if (!(noise >= 0 && noise <= LIMITS.noiseNs)) throw new Error(`Timing noise must be 0-${LIMITS.noiseNs} ns.`)
  if (!Number.isInteger(samples) || samples < 2 || samples > LIMITS.samples) throw new Error(`Samples per guess must be 2-${LIMITS.samples}.`)
}

const sameBytes = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i])

/**
 * Seed of the noise stream of one candidate at one position. Each candidate has its own stream, so
 * raising the number of samples extends the same measurements instead of drawing new ones.
 */
export function candidateSeed(seed, position, candidate) {
  let h = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(position + 1, 0xc2b2ae35), 0x27d4eb2f)
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul(candidate + 1, 0x165667b1), 0x85ebca6b)
  return (h ^ (h >>> 16)) >>> 0
}

/**
 * Byte-by-byte timing attack. For each position the attacker sends the bytes recovered so far, then
 * each of the 256 candidates (later bytes zero), measures `samples` comparisons per candidate and keeps
 * the candidate with the largest mean time; at the last position it keeps the candidate the server
 * accepts, if any. The attacker cannot see when a byte is wrong: after a wrong byte every guess stops
 * at that byte, so later bytes carry no signal. `t` of each position is Welch's t-test between the
 * matching candidate's timings and the other 255 candidates' timings.
 */
export async function timingAttack({ secret, comparison = 'early-exit', noise = 2, samples = 50, seed = 11, pause = null }) {
  checkTimingInputs(secret, noise, samples)
  const recovered = new Uint8Array(secret.length)
  const positions = []
  for (let position = 0; position < secret.length; position++) {
    const means = new Float64Array(256)
    const variances = new Float64Array(256)
    let accepted = null
    const guess = Uint8Array.from(recovered)
    for (let index = position + 1; index < guess.length; index++) guess[index] = 0
    for (let candidate = 0; candidate < 256; candidate++) {
      guess[position] = candidate
      if (sameBytes(guess, secret)) accepted = candidate
      const base = comparisonTime(guess, secret, comparison)
      const rng = seeded(candidateSeed(seed, position, candidate))
      let sum = 0, sumSquares = 0
      for (let s = 0; s < samples; s++) {
        const time = base + noise * rng.gaussian()
        sum += time; sumSquares += time * time
      }
      means[candidate] = sum / samples
      variances[candidate] = Math.max(0, (sumSquares - sum * sum / samples) / (samples - 1))
    }
    const order = Array.from(means.keys()).sort((a, b) => means[b] - means[a] || a - b)
    const [best, second] = order
    const truth = secret[position]
    // Matching candidate against the pooled timings of the other 255 candidates.
    let othersSum = 0, othersSquares = 0
    for (let candidate = 0; candidate < 256; candidate++) {
      if (candidate === truth) continue
      othersSum += means[candidate] * samples
      othersSquares += variances[candidate] * (samples - 1) + means[candidate] ** 2 * samples
    }
    const othersN = 255 * samples
    const othersMean = othersSum / othersN
    const test = welchFromStats(samples, means[truth], variances[truth], othersN, othersMean, Math.max(0, (othersSquares - othersN * othersMean ** 2) / (othersN - 1)))
    const last = position === secret.length - 1
    const pick = last && accepted !== null ? accepted : best
    const standardError = Math.sqrt(variances.reduce((total, value) => total + value, 0) / 256 / samples)
    const median = Float64Array.from(means).sort()[128]
    const lift = means[best] - median
    recovered[position] = pick
    positions.push({
      position, means, top: order.slice(0, 8), best, second, pick, truth, correct: pick === truth,
      method: last && accepted !== null ? 'accepted' : 'timing', accepted, last,
      rankOfTruth: order.indexOf(truth) + 1, median, gapNs: means[best] - means[second],
      // Standard errors of a mean by which the slowest candidate sits above the median candidate. With
      // no signal the largest of 256 noisy means is typically 2.5-3.5 standard errors above the median.
      zScore: standardError > 1e-12 ? lift / standardError : lift > 1e-9 ? Infinity : 0,
      t: test.t, df: test.df, leak: Math.abs(test.t) > TVLA_THRESHOLD,
      prefixCorrect: positions.every(item => item.correct),
    })
    if (pause) await pause()
  }
  const correctBytes = positions.filter(item => item.correct).length
  const first = positions[0]
  return {
    recovered, positions, correctBytes,
    success: correctBytes === secret.length,
    welch: { t: first.t, df: first.df, threshold: TVLA_THRESHOLD, leak: first.leak, position: 0 },
    measurements: 256 * samples * secret.length,
    model: TIMING_MODEL,
  }
}

/**
 * Synthetic power samples at one point of interest: leakage = HW(SBOX[p ⊕ k] ⊕ m) + noise·N(0, 1),
 * with m = 0 unless `masked` (then a fresh random mask per trace: first-order Boolean masking).
 */
export function powerTraces({ keyByte, traces = 400, noise = 1, masked = false, seed = 11 }) {
  if (!Number.isInteger(keyByte) || keyByte < 0 || keyByte > 255) throw new Error('The key byte must be 0-255.')
  if (!Number.isInteger(traces) || traces < 2 || traces > LIMITS.traces) throw new Error(`Traces must be 2-${LIMITS.traces}.`)
  if (!(noise >= 0 && noise <= LIMITS.powerNoise)) throw new Error(`Power noise must be 0-${LIMITS.powerNoise}.`)
  const rng = seeded(seed)
  const plaintexts = new Uint8Array(traces)
  const leakage = new Float64Array(traces)
  for (let i = 0; i < traces; i++) {
    const plaintext = rng.int(256)
    const mask = masked ? rng.int(256) : 0
    plaintexts[i] = plaintext
    leakage[i] = popcount(SBOX[plaintext ^ keyByte] ^ mask) + noise * rng.gaussian()
  }
  return { plaintexts, leakage }
}

/** Trace counts at which the lab keeps the 256 correlations (the Step trace). */
export function checkpoints(traces) {
  return [...[5, 10, 20, 50, 100, 200, 500, 1000].filter(n => n < traces), traces]
}

function argmaxAbs(values) {
  let best = 0
  for (let g = 1; g < values.length; g++) if (Math.abs(values[g]) > Math.abs(values[best])) best = g
  return best
}

/**
 * Correlation power analysis on the hypothesis HW(SBOX[p ⊕ g]) for g = 0…255, updated trace by trace.
 * Returns the final correlations, the best guess (largest |ρ|), the true key's rank after every trace
 * count, snapshots at `snapshotAt`, and `disclosure`: the trace count from which the true key stays
 * ranked first (null if it is not first at the end).
 */
export async function cpaAttack({ plaintexts, leakage, key, snapshotAt = checkpoints(plaintexts.length), pause = null }) {
  const n = plaintexts.length
  if (leakage.length !== n || n < 2) throw new Error('CPA needs at least two traces with one plaintext each.')
  const sumH = new Float64Array(256), sumHH = new Float64Array(256), sumHL = new Float64Array(256)
  let sumL = 0, sumLL = 0
  const rank = new Uint16Array(n + 1)
  const snapshots = []
  const wanted = new Set(snapshotAt)
  const correlations = new Float64Array(256)
  for (let i = 0; i < n; i++) {
    const p = plaintexts[i], l = leakage[i]
    sumL += l; sumLL += l * l
    for (let g = 0; g < 256; g++) {
      const h = SBOX_HW[p ^ g]
      sumH[g] += h; sumHH[g] += h * h; sumHL[g] += h * l
    }
    const count = i + 1
    if (count < 2) continue
    const varL = count * sumLL - sumL * sumL
    for (let g = 0; g < 256; g++) {
      const varH = count * sumHH[g] - sumH[g] * sumH[g]
      const denominator = Math.sqrt(Math.max(0, varH) * Math.max(0, varL))
      correlations[g] = denominator > 1e-9 ? (count * sumHL[g] - sumH[g] * sumL) / denominator : 0
    }
    const target = Math.abs(correlations[key])
    let above = 0
    for (let g = 0; g < 256; g++) if (Math.abs(correlations[g]) > target) above++
    rank[count] = above + 1
    if (wanted.has(count)) snapshots.push({ traces: count, correlations: Float64Array.from(correlations), rank: above + 1, best: argmaxAbs(correlations) })
    if (pause && count % 250 === 0) await pause()
  }
  const best = argmaxAbs(correlations)
  let disclosure = null
  if (rank[n] === 1) {
    disclosure = n
    while (disclosure > 2 && rank[disclosure - 1] === 1) disclosure--
  }
  return { correlations, best, rank, snapshots, disclosure, success: best === key, keyRank: rank[n] }
}

/** Correlation of the true key with unlimited traces: 1/√(1 + σ²/Var(HW)), where Var(HW) = 2 for a uniform byte. */
export const expectedCorrelation = noise => 1 / Math.sqrt(1 + noise * noise / 2)

/**
 * Post-quantum planning model for the `pq-compare` and `pqc-algorithms` tools (courses 25 and 27):
 * Mosca's inequality, a quantum-threat table with the NIST IR 8547 transition status, Grover's
 * ideal-model and depth-limited cost, published resource estimates with their assumptions, size
 * comparisons from sizes.js, and the hybrid X25519 + ML-KEM-768 combiner (HKDF-SHA-256 over
 * ss_mlkem ‖ ss_ecdh, the X25519MLKEM768 order, with a transcript-bound info string). Plain
 * JavaScript; no library imports.
 */

import { concatBytes, utf8 } from './bytes.js'
import { hkdf } from './mac.js'
import { sha256 } from './sha256.js'
import { SIZES } from './sizes.js'

// ---------------------------------------------------------------------------------------------
// Mosca's inequality
// ---------------------------------------------------------------------------------------------

/**
 * x: years the data must stay confidential, y: years the migration takes, z: years until a
 * cryptanalytically relevant quantum computer (an estimate). x + y > z means data protected by
 * quantum-vulnerable key establishment during the migration is at risk. `exposedAfterYear` is the
 * year (from now) after which newly encrypted data outlives z; `exposureYears` how long the last
 * data encrypted with the old algorithms stays exposed after z.
 */
export function mosca({ shelfLife, migrationYears, threatYears }) {
  for (const [value, name] of [[shelfLife, 'x'], [migrationYears, 'y'], [threatYears, 'z']]) {
    if (!Number.isFinite(value) || value < 0 || value > 1000) throw new Error(`${name} must be 0-1000 years.`)
  }
  const total = shelfLife + migrationYears
  const margin = total - threatYears
  return {
    x: shelfLife,
    y: migrationYears,
    z: threatYears,
    total,
    atRisk: total > threatYears,
    margin,
    exposedAfterYear: threatYears - shelfLife,
    exposedToday: shelfLife > threatYears,
    exposureYears: Math.max(0, margin),
  }
}

// ---------------------------------------------------------------------------------------------
// Threats and status
// ---------------------------------------------------------------------------------------------

export const NIST_IR_8547 = Object.freeze({
  document: 'NIST IR 8547 (final, October 2026)',
  deprecatedAfter: 2030,
  disallowedAfter: 2035,
  vulnerable: 'Quantum-vulnerable: deprecated after 2030, disallowed after 2035',
})

/**
 * One row per algorithm family: what a cryptanalytically relevant quantum computer does to it.
 * `effect` is the ideal-model effect; `quantumBits` the remaining security in bits against the
 * best known quantum attack (0 = broken in polynomial time).
 */
export const THREATS = Object.freeze([
  { algorithm: 'RSA (encryption, key transport, signatures)', problem: 'Integer factorization', attack: 'Shor', effect: 'Broken: factoring in polynomial time; larger keys only raise the cost polynomially', quantumBits: 0, status: NIST_IR_8547.vulnerable },
  { algorithm: 'Finite-field Diffie–Hellman, MQV', problem: 'Discrete logarithm', attack: 'Shor', effect: 'Broken: discrete logarithms in polynomial time', quantumBits: 0, status: NIST_IR_8547.vulnerable },
  { algorithm: 'ECDH (X25519, P-256), ECDSA, EdDSA', problem: 'Elliptic-curve discrete logarithm', attack: 'Shor', effect: 'Broken: discrete logarithms in polynomial time, with fewer logical qubits than RSA of similar strength', quantumBits: 0, status: NIST_IR_8547.vulnerable },
  { algorithm: 'AES-128', problem: 'Key search (unstructured)', attack: 'Grover', effect: 'Ideal model: about 2^64 sequential iterations, so the security in bits halves; depth limits and error correction make the real attack far costlier', quantumBits: 64, status: 'Approved; meets NIST security category 1' },
  { algorithm: 'AES-256', problem: 'Key search (unstructured)', attack: 'Grover', effect: 'Ideal model: about 2^128 iterations', quantumBits: 128, status: 'Approved; meets NIST security category 5' },
  { algorithm: 'SHA-256, SHA3-256', problem: 'Preimage and collision search', attack: 'Grover (preimages)', effect: 'Preimages: about 2^128 iterations; collisions: little practical quantum gain over classical parallel search', quantumBits: 128, status: 'Approved' },
  { algorithm: 'HMAC-SHA-256 (256-bit key)', problem: 'Key search (unstructured)', attack: 'Grover', effect: 'Ideal model: about 2^128 iterations for the key', quantumBits: 128, status: 'Approved' },
  { algorithm: 'ML-KEM (FIPS 203)', problem: 'Module-LWE', attack: 'None known beyond generic speed-ups', effect: 'No efficient quantum attack is known (a belief, not a proof)', quantumBits: null, status: 'Approved (FIPS 203, August 2024)' },
  { algorithm: 'ML-DSA (FIPS 204)', problem: 'Module-LWE and Module-SIS', attack: 'None known beyond generic speed-ups', effect: 'No efficient quantum attack is known (a belief, not a proof)', quantumBits: null, status: 'Approved (FIPS 204, August 2024)' },
  { algorithm: 'SLH-DSA (FIPS 205)', problem: 'Hash-function security', attack: 'Grover (generic)', effect: 'Parameters already account for Grover on the hash function', quantumBits: null, status: 'Approved (FIPS 205, August 2024)' },
])

/**
 * Published resource estimates: engineering estimates under explicit hardware assumptions, never
 * predictions of when such a machine will exist.
 */
export const RESOURCE_ESTIMATES = Object.freeze([
  { source: 'Gidney and Ekerå (2019)', target: 'RSA-2048', resources: 'about 20 million noisy qubits for about 8 hours', assumptions: '0.1% physical gate error, 1 µs surface-code cycle, 10 µs reaction time, nearest-neighbour planar grid' },
  { source: 'Gidney (2025)', target: 'RSA-2048', resources: 'fewer than 1 million noisy qubits for less than a week', assumptions: 'same hardware assumptions (0.1% gate error, 1 µs cycle, 10 µs reaction time, square grid)' },
  { source: 'Roetteler, Naehrig, Svore and Lauter (2017)', target: 'ECDLP on P-256', resources: 'about 2,330 logical qubits', assumptions: 'logical (error-corrected) qubits only; the physical overhead of error correction comes on top' },
])

/**
 * Grover's cost for a k-bit key. Ideal model: (π/4)·2^(k/2) sequential iterations. With a depth limit
 * of 2^depthBits iterations per instance, S = 2^k / 2^(2·depthBits) instances run in parallel and the
 * total work is 2^(k − depthBits) iterations (π/4 ignored).
 */
export function groverCost(keyBits, depthBits = null) {
  if (!Number.isInteger(keyBits) || keyBits < 1 || keyBits > 1024) throw new Error('Key size must be 1-1024 bits.')
  const ideal = { classicalAverageLog2: keyBits - 1, iterationsLog2: keyBits / 2, iterations: (Math.PI / 4) * 2 ** (keyBits / 2) }
  if (depthBits === null || depthBits >= keyBits / 2) return { ...ideal, depthLimited: null }
  return { ...ideal, depthLimited: { depthBits, instancesLog2: keyBits - 2 * depthBits, totalLog2: keyBits - depthBits } }
}

// ---------------------------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------------------------

export const BASELINE = Object.freeze({ kem: 'X25519', signature: 'Ed25519' })

/**
 * Size rows of one family from sizes.js: public key, the per-exchange object (KEM ciphertext or
 * key share; signature) and the bytes on the wire (public key + that object), with the ratio to the
 * classical baseline (X25519 or Ed25519).
 */
export function sizeRows(family) {
  if (!BASELINE[family]) throw new Error('The family is kem or signature.')
  const field = family === 'kem' ? 'ciphertext' : 'signature'
  const base = SIZES[BASELINE[family]]
  const baseWire = base.publicKey + base[field]
  return Object.entries(SIZES).filter(([, entry]) => entry.family === family).map(([algorithm, entry]) => ({
    algorithm,
    standard: entry.standard,
    category: entry.category,
    publicKey: entry.publicKey,
    secretKey: entry.secretKey,
    object: entry[field],
    wire: entry.publicKey + entry[field],
    ratio: (entry.publicKey + entry[field]) / baseWire,
    assumption: entry.assumption,
    quantumVulnerable: Boolean(entry.quantumVulnerable),
  }))
}

/**
 * Measured byte lengths of a run against sizes.js. `measured` holds any of publicKey, secretKey,
 * ciphertext, sharedSecret, signature.
 */
export function compareSizes(algorithm, measured) {
  const entry = SIZES[algorithm]
  if (!entry) throw new Error(`Unknown algorithm ${algorithm}.`)
  return Object.entries(measured).filter(([field]) => entry[field] !== undefined).map(([field, length]) => ({ field, measured: length, expected: entry[field], match: length === entry[field] }))
}

// ---------------------------------------------------------------------------------------------
// Hybrid X25519 + ML-KEM-768 combiner
// ---------------------------------------------------------------------------------------------

export const HYBRID_LABEL = 'VoltQuest lab hybrid KEM v1: ML-KEM-768 + X25519, HKDF-SHA-256'

/**
 * info = UTF-8(HYBRID_LABEL) ‖ SHA-256(transcript), where the transcript is every public value in
 * order, each prefixed with its 2-byte length: the receiver's X25519 public key, the sender's
 * ephemeral X25519 public key, the ML-KEM-768 encapsulation key and ciphertext. Binding these makes
 * the derived key depend on the exact exchange.
 */
export function hybridInfo({ receiverX25519, senderX25519, encapsulationKey, ciphertext }) {
  const parts = [receiverX25519, senderX25519, encapsulationKey, ciphertext]
  if (parts.some(part => !(part instanceof Uint8Array) || part.length > 65535)) throw new Error('Transcript parts are byte arrays of at most 65,535 bytes.')
  const transcript = concatBytes(...parts.flatMap(part => [Uint8Array.of(part.length >>> 8, part.length & 255), part]))
  const transcriptHash = sha256(transcript)
  return { info: concatBytes(utf8(HYBRID_LABEL), transcriptHash), transcriptHash, transcriptLength: transcript.length }
}

/** The combiner's input keying material: the ML-KEM-768 secret first, then the X25519 secret (as in X25519MLKEM768). */
export function hybridIkm({ ssMlkem, ssEcdh }) {
  if (ssEcdh?.length !== 32 || ssMlkem?.length !== 32) throw new Error('Both shared secrets are 32 bytes.')
  return concatBytes(ssMlkem, ssEcdh)
}

/** HKDF-SHA-256(IKM = ss_mlkem ‖ ss_ecdh, salt = empty, info, 32 bytes) on the teaching HKDF. */
export function hybridCombine({ ssMlkem, ssEcdh, info, length = 32 }) {
  return hkdf(hybridIkm({ ssMlkem, ssEcdh }), new Uint8Array(0), info, length).okm
}

/** Median of a list of numbers. */
export function median(values) {
  if (!values.length) return NaN
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

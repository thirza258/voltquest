/**
 * Constructions of course 30 (tool `constructions`): RFC 9162 Merkle trees with inclusion proofs,
 * hash commitments, Even–Goldreich–Lempel 1-out-of-2 oblivious transfer with toy RSA, and
 * Freivalds' probabilistic check of a matrix product. SHA-256 is the verified teaching
 * implementation; randomness is seeded so every run replays. Teaching code: toy RSA moduli are
 * factorable in milliseconds, and nothing here is constant-time.
 */

import { bytesToHex, concatBytes, utf8 } from './bytes.js'
import { gcd, isProbablePrime, modInverse, modPow, toBytes } from './math.js'
import { seeded } from './random.js'
import { sha256 } from './sha256.js'

export const MAX_LEAVES = 1024

// ---------------------------------------------------------------------------------------------
// Merkle trees (RFC 9162 §2.1, the RFC 6962 tree hash with SHA-256)
// ---------------------------------------------------------------------------------------------

/** Leaf hash: SHA-256(0x00 ‖ data). */
export const leafHash = data => sha256(concatBytes(Uint8Array.of(0), data))
/** Interior node hash: SHA-256(0x01 ‖ left ‖ right). */
export const nodeHash = (left, right) => sha256(concatBytes(Uint8Array.of(1), left, right))

/** The largest power of two smaller than n (n ≥ 2): RFC 9162's split point k, k < n ≤ 2k. */
export function splitPoint(n) {
  if (!Number.isInteger(n) || n < 2) throw new Error('A split needs at least two leaves.')
  let k = 1
  while (k * 2 < n) k *= 2
  return k
}

const checkLeaves = leaves => {
  if (!Array.isArray(leaves) || leaves.length > MAX_LEAVES) throw new Error(`A tree has 0-${MAX_LEAVES} leaves here.`)
}

/**
 * Builds the tree. Returns the root (MTH; SHA-256 of the empty string for no leaves) and every node
 * as { key, start, end, height, hash, left, right } where [start, end) is the range of leaves below
 * it and `left`/`right` are child keys (null for leaves). Heights count from the leaves (0).
 */
export function buildTree(leaves) {
  checkLeaves(leaves)
  const nodes = new Map()
  if (!leaves.length) return { root: sha256(new Uint8Array(0)), size: 0, nodes, rootKey: null }
  const build = (start, end) => {
    const key = `${start}-${end}`
    if (end - start === 1) {
      nodes.set(key, { key, start, end, height: 0, hash: leafHash(leaves[start]), left: null, right: null })
      return nodes.get(key)
    }
    const k = splitPoint(end - start)
    const left = build(start, start + k), right = build(start + k, end)
    nodes.set(key, { key, start, end, height: Math.max(left.height, right.height) + 1, hash: nodeHash(left.hash, right.hash), left: left.key, right: right.key })
    return nodes.get(key)
  }
  const root = build(0, leaves.length)
  return { root: root.hash, size: leaves.length, nodes, rootKey: root.key }
}

/**
 * Inclusion proof PATH(m, D[n]) of RFC 9162 §2.1.3.1, leaf level first. Each element names the
 * subtree it summarises ([start, end)) and whether it sits left or right of the path.
 */
export function inclusionProof(tree, index) {
  if (!tree.size || !Number.isInteger(index) || index < 0 || index >= tree.size) throw new Error(`Choose a leaf from 0 to ${tree.size - 1}.`)
  const path = (m, start, end) => {
    if (end - start === 1) return []
    const k = splitPoint(end - start)
    if (m < start + k) return [...path(m, start, start + k), { ...tree.nodes.get(`${start + k}-${end}`), side: 'right' }]
    return [...path(m, start + k, end), { ...tree.nodes.get(`${start}-${start + k}`), side: 'left' }]
  }
  return path(index, 0, tree.size)
}

/**
 * Verification algorithm of RFC 9162 §2.1.3.2: recomputes the root from the leaf hash and the
 * proof hashes using only the leaf index and tree size. Returns { ok, computed, steps, reason }.
 */
export function verifyInclusion({ leafIndex, treeSize, leafHash: hash, proof, root }) {
  const steps = []
  if (!Number.isInteger(leafIndex) || !Number.isInteger(treeSize) || leafIndex < 0 || leafIndex >= treeSize) return { ok: false, computed: null, steps, reason: 'The leaf index is not below the tree size.' }
  let fn = leafIndex, sn = treeSize - 1, r = hash
  for (const p of proof) {
    if (sn === 0) return { ok: false, computed: r, steps, reason: 'The proof is longer than the tree allows.' }
    if (fn % 2 === 1 || fn === sn) {
      r = nodeHash(p, r)
      steps.push({ side: 'left', sibling: p, result: r })
      if (fn % 2 === 0) while (fn % 2 === 0 && fn !== 0) { fn = Math.floor(fn / 2); sn = Math.floor(sn / 2) }
    } else {
      r = nodeHash(r, p)
      steps.push({ side: 'right', sibling: p, result: r })
    }
    fn = Math.floor(fn / 2); sn = Math.floor(sn / 2)
  }
  if (sn !== 0) return { ok: false, computed: r, steps, reason: 'The proof is shorter than the tree requires.' }
  const ok = bytesToHex(r) === bytesToHex(root)
  return { ok, computed: r, steps, reason: ok ? 'The recomputed root equals the trusted root.' : 'The recomputed root differs from the trusted root.' }
}

/** A one-bit change: flips the lowest bit of the last byte (an empty leaf becomes "!"). */
export function tamperBytes(bytes) {
  if (!bytes.length) return utf8('!')
  const copy = Uint8Array.from(bytes)
  copy[copy.length - 1] ^= 1
  return copy
}

// ---------------------------------------------------------------------------------------------
// Hash commitments
// ---------------------------------------------------------------------------------------------

export const SALT_BYTES = 16

/** c = SHA-256(salt ‖ value) with a fixed-length salt, or SHA-256(value) without one. */
export const commit = (value, salt = null) => sha256(salt ? concatBytes(salt, value) : value)

/** Opening check: the receiver recomputes the commitment from the revealed value (and salt). */
export const verifyOpening = (commitment, value, salt = null) => bytesToHex(commit(value, salt)) === bytesToHex(commitment)

/** The attacker's dictionary of a small value space: coin, yes/no, rock-paper-scissors, 0-1000. */
export function smallValueSpace() {
  const words = ['heads', 'tails', 'yes', 'no', 'true', 'false', 'rock', 'paper', 'scissors', 'buy', 'sell', 'accept', 'reject']
  const cased = words.flatMap(word => [word, word[0].toUpperCase() + word.slice(1), word.toUpperCase()])
  return [...cased, ...Array.from({ length: 1001 }, (_, i) => String(i))]
}

/**
 * Hashes every candidate (with the salt if the attacker knows it) until one matches the
 * commitment. Bounded by `limit` candidates.
 */
export function bruteForceCommitment(commitment, candidates, { salt = null, limit = 100_000 } = {}) {
  const target = bytesToHex(commitment)
  let tries = 0
  for (const candidate of candidates) {
    if (tries >= limit) break
    tries += 1
    if (bytesToHex(commit(utf8(candidate), salt)) === target) return { found: true, value: candidate, tries }
  }
  return { found: false, value: null, tries }
}

// ---------------------------------------------------------------------------------------------
// Even–Goldreich–Lempel 1-out-of-2 oblivious transfer with toy RSA
// ---------------------------------------------------------------------------------------------

export const TOY_RSA_E = 65537n

/** A seeded toy RSA key with two distinct `bits`-bit primes (8-32 bits) and e = 65537. */
export function toyRsaKey(rng, bits = 16) {
  if (!Number.isInteger(bits) || bits < 8 || bits > 32) throw new Error('Toy RSA primes have 8-32 bits here.')
  const low = 2 ** (bits - 1)
  const prime = exclude => {
    for (let attempt = 0; attempt < 100_000; attempt++) {
      const candidate = BigInt(low + rng.int(low)) | 1n
      if (candidate !== exclude && isProbablePrime(candidate) && gcd(candidate - 1n, TOY_RSA_E) === 1n) return candidate
    }
    throw new Error('No toy prime found.')
  }
  const p = prime(0n), q = prime(p)
  const phi = (p - 1n) * (q - 1n)
  return { p, q, n: p * q, e: TOY_RSA_E, d: modInverse(TOY_RSA_E, phi), phi }
}

/** Fixed-length big-endian bytes of a residue modulo n. */
export function residueBytes(value, n) {
  const length = toBytes(n - 1n).length
  const raw = toBytes(value)
  const out = new Uint8Array(length)
  out.set(raw, length - raw.length)
  return out
}

/** Pad from a residue k: SHA-256(I2OSP(k) ‖ counter₃₂) blocks, truncated to `length` bytes. */
export function otPad(k, n, length) {
  if (!Number.isInteger(length) || length < 0 || length > 4096) throw new Error('Pads are 0-4096 bytes.')
  const key = residueBytes(k, n)
  const blocks = []
  for (let counter = 0; blocks.length * 32 < length; counter++) {
    blocks.push(sha256(concatBytes(key, Uint8Array.of(counter >>> 24, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255))))
  }
  return concatBytes(...blocks).slice(0, length)
}

const xor = (a, b) => Uint8Array.from(a, (byte, i) => byte ^ b[i])

/**
 * One EGL transfer. Sender: toy RSA (n, e, d), random x0, x1 ∈ Z_n. Receiver with choice b: random
 * k, v = x_b + kᵉ mod n. Sender: k_i = (v − x_i)ᵈ mod n, cᵢ = mᵢ ⊕ pad(kᵢ). Receiver: m_b = c_b ⊕
 * pad(k). The original EGL adds kᵢ to the message modulo n; the pad carries messages longer than
 * the toy modulus.
 */
export function eglTransfer({ messages, choice, seed, bits = 16 }) {
  if (!Array.isArray(messages) || messages.length !== 2) throw new Error('The sender needs exactly two messages.')
  if (choice !== 0 && choice !== 1) throw new Error('The receiver chooses 0 or 1.')
  const rng = seeded(seed)
  const key = toyRsaKey(rng, bits)
  const { n, e, d } = key
  const x = [rng.bigBelow(n), rng.bigBelow(n)]
  const k = rng.bigBelow(n)
  const v = (x[choice] + modPow(k, e, n)) % n
  const keys = x.map(xi => modPow(((v - xi) % n + n) % n, d, n))
  const ciphertexts = messages.map((message, i) => xor(message, otPad(keys[i], n, message.length)))
  const received = xor(ciphertexts[choice], otPad(k, n, ciphertexts[choice].length))
  const other = xor(ciphertexts[1 - choice], otPad(k, n, ciphertexts[1 - choice].length))
  // Both choices explain v: for each i, k_iᵉ + x_i ≡ v (mod n), so v hides the choice.
  const consistent = keys.map((ki, i) => (modPow(ki, e, n) + x[i]) % n === v)
  return { key, x, k, v, keys, ciphertexts, received, other, consistent, choice }
}

// ---------------------------------------------------------------------------------------------
// Freivalds' check of C = A·B
// ---------------------------------------------------------------------------------------------

export const MAX_MATRIX = 64

/** Product of two integer matrices (n×n). */
export function matMul(A, B) {
  return A.map(row => Array.from({ length: B[0].length }, (_, j) => row.reduce((sum, a, k) => sum + a * B[k][j], 0)))
}

export const matVec = (M, v) => M.map(row => row.reduce((sum, a, j) => sum + a * v[j], 0))

/**
 * Rounds of Freivalds' test: a random r ∈ {0,1}ⁿ per round, compare A·(B·r) with C·r. If C ≠ A·B a
 * round detects it with probability ≥ 1/2, so k rounds miss with probability ≤ 2⁻ᵏ.
 */
export function freivaldsRounds({ A, B, C, rounds, rng }) {
  const n = A.length
  if (!n || n > MAX_MATRIX) throw new Error(`Matrices are 1-${MAX_MATRIX} wide here.`)
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 200) throw new Error('Run 1-200 rounds.')
  const log = []
  for (let round = 0; round < rounds; round++) {
    const r = Array.from({ length: n }, () => rng.int(2))
    const Br = matVec(B, r), ABr = matVec(A, Br), Cr = matVec(C, r)
    log.push({ r, Br, ABr, Cr, equal: ABr.every((value, i) => value === Cr[i]) })
  }
  const first = log.findIndex(entry => !entry.equal)
  return { log, detected: first >= 0, firstDetection: first >= 0 ? first + 1 : null }
}

const streamSeed = (seed, index) => ((Number(seed) >>> 0) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0

/**
 * A seeded experiment: A and B with entries 0-9, C = A·B, optionally one entry of C off by 1-5,
 * then `rounds` Freivalds rounds from an independent stream.
 */
export function freivaldsExperiment({ size, rounds, injectError, seed, roundSeed = streamSeed(seed, 1) }) {
  if (!Number.isInteger(size) || size < 1 || size > MAX_MATRIX) throw new Error(`Matrix size must be 1-${MAX_MATRIX}.`)
  const rng = seeded(seed)
  const matrix = () => Array.from({ length: size }, () => Array.from({ length: size }, () => rng.int(10)))
  const A = matrix(), B = matrix()
  const product = matMul(A, B)
  const C = product.map(row => [...row])
  let error = null
  if (injectError) {
    error = { row: rng.int(size), col: rng.int(size), delta: 1 + rng.int(5) }
    C[error.row][error.col] += error.delta
  }
  return { A, B, C, product, error, ...freivaldsRounds({ A, B, C, rounds, rng: seeded(roundSeed) }) }
}

/** Fraction of `runs` independent round streams that detect the error, for 1…maxRounds rounds. */
export function freivaldsDetectionRates({ size, seed, maxRounds, runs = 1000 }) {
  if (!Number.isInteger(runs) || runs < 1 || runs > 20_000) throw new Error('Use 1-20,000 runs.')
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 30) throw new Error('Use 1-30 rounds.')
  const base = freivaldsExperiment({ size, rounds: 1, injectError: true, seed })
  const detectedBy = new Array(maxRounds).fill(0)
  for (let run = 0; run < runs; run++) {
    const { firstDetection } = freivaldsRounds({ A: base.A, B: base.B, C: base.C, rounds: maxRounds, rng: seeded(streamSeed(seed, 1000 + run)) })
    if (firstDetection) for (let k = firstDetection; k <= maxRounds; k++) detectedBy[k - 1] += 1
  }
  return detectedBy.map((count, i) => ({ rounds: i + 1, detected: count, runs, rate: count / runs, bound: 1 - 2 ** -(i + 1) }))
}
